import { create } from "zustand";
import { devtools } from "zustand/middleware";
import { LiveManager } from "../ui/services/liveManager";
import { AudioVolume, ConnectionState, TranscriptItem } from "@/types";
import { AVAILABLE_LANGUAGES, AVAILABLE_PROFICIENCY_LEVELS, AVAILABLE_TOPICS, AVAILABLE_VOICES } from "@/lib/constants";

type AudioStore = {
  connectionState: ConnectionState;
  error: string | null;
  isMuted: boolean;
  liveManagerInstance: LiveManager | null;
  selectedLanguage : string;
  selectedProficiencyLevel : string;
  selectedTopic : string;
  selectedAssistantVoice : string;
  setSelectedLanguage: (lang: string)=> void;
  setSelectedProficiencyLevel: (prof: string)=> void;
  setSelectedTopic: (topic: string)=> void;
  setSelectedAssistantVoice: (voice: string)=> void;

  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  toggleMute: () => void;
  transcript: TranscriptItem[];
  audioVolume: AudioVolume;
};

export const useAudioStore = create<AudioStore>()(
  devtools((set, get) => ({
    connectionState: ConnectionState.DISCONNECTED,
    liveManagerInstance: null,
    error: null,
    isMuted: false,
    transcript: [],
    audioVolume: { input: 0, output: 0 },
    selectedLanguage: AVAILABLE_LANGUAGES[0].code,
    selectedProficiencyLevel: AVAILABLE_PROFICIENCY_LEVELS[0].label,
    selectedTopic: AVAILABLE_TOPICS[0],
    selectedAssistantVoice: AVAILABLE_VOICES[0].name,

    setSelectedLanguage: (lang: string) => {
      set({selectedLanguage: lang})
    },
    setSelectedProficiencyLevel: (prof: string) => {
      set({selectedProficiencyLevel: prof})
    },
    setSelectedTopic: (topic: string) => {
      set({selectedTopic: topic})
    },
    setSelectedAssistantVoice: (voice: string) => {
      set({selectedAssistantVoice: voice})
    },

    toggleMute: () => {
      const state = get();
      const newState = !state.isMuted;
      set({ isMuted: newState });
      state.liveManagerInstance?.setMute(newState);
    },
    connect: async () => {
      
      const state = get();

      // get ephemeral token
      const response = await fetch('/api/token');
      if(!response.ok){
           set({error: "Failed to generate token. "});
      };

      const {token} = await response.json();
      // console.log("token:", token);

      if (
        state.connectionState === ConnectionState.CONNECTING ||
        state.connectionState === ConnectionState.CONNECTED
      ) {
        return;
      }

      set({ error: null });

      // check permission

      try {
        await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        set({ error: "Microphone permission denied" });
      }

      // create LiveManager (singleton)
      let manager = state.liveManagerInstance;
      if (!manager) {
        manager = new LiveManager({
          onStateChange: (state) => set({ connectionState: state }),
          onError: (err) => set({ error: err }),
          onTranscript: (sender, text, isPartial) => {
            return set((state) => {
              const newTranscript = [...state.transcript];

              const existingIndex = newTranscript.findLastIndex((item) => {
                return item.sender === sender && item.isPartial;
              });

              //Partial message exists
              if (existingIndex !== -1) {
                newTranscript[existingIndex] = {
                  ...newTranscript[existingIndex],
                  text,
                  isPartial,
                };

                return {transcript: newTranscript};
              }
              else {
                  if(text){
                    newTranscript.push({
                      id: crypto.randomUUID(),
                      sender,
                      text,
                      isPartial,
                  });
                  return { transcript: newTranscript };
                  };
                  return {};
              };
            });
          },
          onAudioLevel: (level: number, type: "input" | "output") => {
            set((state) => ({
              audioVolume: {
                ...state.audioVolume,
                [type]: level,
              },
            }));
          },
        }, token.name,);
        set({ liveManagerInstance: manager });
      };

      const selectedLang = AVAILABLE_LANGUAGES.find(
        (l) => l.code === state.selectedLanguage,
      );

      // create session
      manager.startSession({
        selected_assistant_voice:
          state.selectedAssistantVoice,
        selected_launguage_code:
          selectedLang?.code || "en-US",
        selected_launguage_name:
          selectedLang?.name || "English",
        selected_launguage_region:
          selectedLang?.region || "US",
        description: state.selectedTopic,
        selected_topic: state.selectedTopic,
        selected_proefficent_level:
          state.selectedProficiencyLevel,
      });
    },
    disconnect: async ()=> {
      const state = get();
      if(state.liveManagerInstance){
         state.liveManagerInstance.disconnect();
       
         set({liveManagerInstance: null});

         set({connectionState: ConnectionState.DISCONNECTED});

    };

    }
  })),
);
