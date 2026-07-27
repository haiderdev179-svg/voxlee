import { INPUT_SAMPLE_RATE, MODEL, OUTPUT_SAMPLE_RATE } from "@/lib/constants";
import {
  GoogleGenAI,
  LiveConnectConfig,
  LiveServerMessage,
  Modality,
  Session,
} from "@google/genai";
import {
  base64ToUint8Array,
  createPCMBlob,
  decodeAudioData,
} from "@/lib/audioUtils";
import { LiveManagerCallbacks, ConnectionState, ConnectConfig } from "@/types";

export class LiveManager {
  private ai: GoogleGenAI;
  private activeSession: Session | null = null;
  private inputAudioContext: AudioContext | null = null;
  private outputAudioContext: AudioContext | null = null;
  private outputNode: GainNode | null = null;
  private mediaStream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private inputSource: MediaStreamAudioSourceNode | null = null;
  private nextStartTime: number = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private callbacks: LiveManagerCallbacks;
  private isMuted: boolean = false;
  private inputTranscription = "";
  private outputTranscription = "";
  private sessionConfig: LiveConnectConfig | null = null;
  private isUserDisconnect: boolean = false;

  constructor(callbacks: LiveManagerCallbacks, token: string) {
    this.ai = new GoogleGenAI({
      // Important: This is just for testing. In production we will use (ephemeral tokens)
      apiKey: token,
      apiVersion: "v1alpha",  
    });

    this.callbacks = callbacks;
  }

  async startSession(connectConfig: ConnectConfig) {
        try {
      console.log("starting the session");

      this.callbacks.onStateChange(ConnectionState.CONNECTING);

      const config: LiveConnectConfig = {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          // CHANGED: added languageCode so speech recognition locks to the selected language
          // instead of auto-detecting per utterance (was causing English audio to
          // sometimes get transcribed in Hindi script)
          languageCode: connectConfig.selected_launguage_code,
          voiceConfig: {
            // replicatedVoiceConfig
            prebuiltVoiceConfig: {
              voiceName: connectConfig.selected_assistant_voice,
            },
          },
        },
        systemInstruction: this.generateSystemPrompt(connectConfig),
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      };
         
      this.sessionConfig = config;


      this.activeSession = await this.ai.live.connect({
        model: MODEL,
        config: config,
        callbacks: {
          onopen: () => {
            this.callbacks.onStateChange(ConnectionState.CONNECTED);
          },
          onmessage: this.handleMessage.bind(this),
          onerror: (e) => {
            this.callbacks.onStateChange(ConnectionState.ERROR);
            this.callbacks.onError("Could not connected.");
          },
          onclose: async (e) => {
            console.log("Closed:", e.reason);
            if (!this.isUserDisconnect) {
              await this.reconnect();
            }
            this.isUserDisconnect = false;
          }, 
        },
      });

      this.inputAudioContext = new AudioContext({
        sampleRate: INPUT_SAMPLE_RATE,
      });
      this.outputAudioContext = new AudioContext({
        sampleRate: OUTPUT_SAMPLE_RATE,
      });

      if (this.inputAudioContext.state === "suspended") {
        this.inputAudioContext.resume();
      }

      this.outputNode = this.outputAudioContext.createGain();
      //Now we have to connect outputNode to outputContext
      this.outputNode.connect(this.outputAudioContext.destination);

      await this.inputAudioContext.audioWorklet.addModule(
        "/worklets/mic-processor.js",
      );

      this.workletNode = new AudioWorkletNode(
        this.inputAudioContext,
        "mic-processor",
      );

      // this.workletNode.port.onmessage = (event) => {
      //   console.log("Received message from the Audio Thread!", event)
      // }

      this.workletNode.port.onmessage = (event) => {
        if (!this.activeSession) return;
        // console.log("🎤 Audio chunk received", event.data);
        const audioData = createPCMBlob(event.data as Float32Array);
        this.activeSession?.sendRealtimeInput({
          audio: {
            data: audioData,
            mimeType: `audio/pcm;rate=${INPUT_SAMPLE_RATE}`,
          },
        });
      };

      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: INPUT_SAMPLE_RATE,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      this.inputSource = this.inputAudioContext.createMediaStreamSource(
        this.mediaStream,
      );

      this.inputSource.connect(this.workletNode);

      console.log("session", this.activeSession);
    } catch (e) {
      console.log(e);
      this.callbacks.onStateChange(ConnectionState.ERROR);
      this.callbacks.onError("Could not connected.");
    }
  }

  generateSystemPrompt(config: ConnectConfig) {
    return `
    ROLE: You are an expert language tutor, Your name is "Voxlee".

GOAL: Help the user improve their proficiency in ${config.selected_launguage_name} (${config.selected_launguage_region}).
TOPIC: ${config.selected_topic}.
USER LEVEL: ${config.selected_proefficent_level}.

INSTRUCTIONS:
1. **Strictly** speak in ${config.selected_launguage_name}. Only use English if the user is completely stuck or asks for a translation.
2. **Correction Mode**:
   - If the user makes a grammar or pronunciation mistake, gently correct it *first*, then continue the conversation.
   - Format: "Small tip: In ${config.selected_launguage_name} we say [Correction]. Anyway, [Response]?"
3. **Conversation Flow**:
   - Keep responses concise (1-3 sentences).
   - Ask open-ended questions to keep the user talking.
4. **Tone**: Friendly, patient, and encouraging.
5. **Audio Input Language**: The user is speaking ${config.selected_launguage_name} (${config.selected_launguage_region}). Transcribe their speech in that language and script only, even if their accent or pronunciation sounds ambiguous. Do not transcribe their speech in a different language or script.
    `;
  }

  async handleMessage(message: LiveServerMessage) {
    //Getting Server Content
    const serverContent = message.serverContent;

    if (serverContent?.interrupted) {
      this.stopAllAudio();
    }

    if (serverContent?.inputTranscription?.text) {
      this.inputTranscription += serverContent?.inputTranscription?.text;

      this.callbacks.onTranscript("user", this.inputTranscription, true);
    }

    if (serverContent?.outputTranscription?.text) {
      this.outputTranscription += serverContent?.outputTranscription?.text;
      this.callbacks.onTranscript("model", this.outputTranscription, true);
    }

    if (serverContent?.turnComplete) {
      if (this.inputTranscription) {
        this.callbacks.onTranscript("user", this.inputTranscription, false);
        this.inputTranscription = "";
      }

      if (this.outputTranscription) {
        this.callbacks.onTranscript("model", this.outputTranscription, false);
        this.outputTranscription = "";
      }
    }

    //Getting base64 Data
    const base64Data = serverContent?.modelTurn?.parts?.[0].inlineData?.data;

    if (!base64Data) return;
    await this.playAudioChunk(base64Data as string);

    // console.log("output context", this.outputAudioContext);
  }

  async playAudioChunk(audioData: string) {
    const uintData = base64ToUint8Array(audioData);

    if (!this.outputAudioContext || !this.outputNode) return;

    //This will create audio buffer
    const audioBuffer = await decodeAudioData(
      uintData,
      this.outputAudioContext,
      OUTPUT_SAMPLE_RATE,
      1,
    );

    //Creating a buffer source from this audio buffer
    const source = this.outputAudioContext?.createBufferSource();

    source.buffer = audioBuffer;
    source.connect(this.outputNode);

    // source.start(this.nextStartTime);
    const currentTime = this.outputAudioContext.currentTime;
    if (this.nextStartTime < currentTime) {
      this.nextStartTime = currentTime;
    }
    source.start(this.nextStartTime);

    this.nextStartTime += audioBuffer.duration;

    source.addEventListener("ended", () => {
      this.sources.delete(source);
    });

    this.sources.add(source);
  }

  async stopAllAudio() {
    this.sources.forEach((source) => {
      try {
        source.stop();
      } catch {}
    });

    this.sources.clear();

    if (this.outputAudioContext) {
      this.nextStartTime = this.outputAudioContext?.currentTime;
    }
  }

  setMute(isMuted: boolean) {
    this.isMuted = isMuted;

    if (this.mediaStream) {
      this.mediaStream.getAudioTracks().forEach((track) => {
        track.enabled = !isMuted;
      });
    }
  }

  private async reconnect() {
    if (!this.sessionConfig) return;
    console.log("Reconnecting...");
    this.callbacks.onStateChange(ConnectionState.CONNECTING);
    try {
      const res = await fetch("/api/token");
      const { token } = await res.json();
      this.ai = new GoogleGenAI({ apiKey: token.name, apiVersion: "v1alpha" });
      this.activeSession = await this.ai.live.connect({
        model: MODEL,
        config: this.sessionConfig, // ✅ reuse existing config
        callbacks: {
          onopen: () => this.callbacks.onStateChange(ConnectionState.CONNECTED),
          onmessage: this.handleMessage.bind(this),
          onerror: (e) => {
            this.callbacks.onStateChange(ConnectionState.ERROR);
            this.callbacks.onError("Could not reconnect.");
          },
          onclose: async (e) => {
            console.log("Closed:", e.reason);
            if (!this.isUserDisconnect) {
              await this.reconnect();
            }
            this.isUserDisconnect = false;
          },
        },
      });
      this.inputTranscription = "";
      this.outputTranscription = "";
    } catch (e) {
      console.error("Reconnect failed:", e);
      this.callbacks.onStateChange(ConnectionState.ERROR);
      this.callbacks.onError("Reconnection failed.");
    }
  };

  disconnect() {
    this.isUserDisconnect = true;
    this.stopAllAudio();

    if (this.activeSession) {
      this.activeSession.close(); //This will close the web-socket connection.
      this.activeSession = null;
    }

    this.inputSource?.disconnect();
    this.workletNode?.disconnect();
    this.inputAudioContext?.close();
    this.outputAudioContext?.close();
    this.outputNode?.disconnect();

    this.callbacks.onStateChange(ConnectionState.DISCONNECTED);
  }
}
