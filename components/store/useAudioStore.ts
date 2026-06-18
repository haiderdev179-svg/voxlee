import { create } from "zustand";
import { devtools } from "zustand/middleware";
import { LiveManager } from "../ui/services/liveManager";
import { AudioVolume, ConnectionState, TranscriptItem } from "@/types";

type AudioStore = {
  connectionState: ConnectionState;
  error: string | null;
  isMuted: boolean;
  liveManagerInstance: LiveManager | null;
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
    toggleMute: () => {
      const state = get();
      const newState = !state.isMuted;
      set({ isMuted: newState });
      state.liveManagerInstance?.setMute(newState);
    },
    connect: async () => {
      const state = get();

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
        });
        set({ liveManagerInstance: manager });
      }

      // create session
      manager.startSession();
    },
    disconnect: async ()=> {
      const state = get();
      if(state.liveManagerInstance){
         state.liveManagerInstance.disconnect();
       
         set({liveManagerInstance: undefined});

         set({connectionState: ConnectionState.DISCONNECTED});

    };
    }
  })),
);
