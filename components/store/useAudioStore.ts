import { create } from "zustand";
import { devtools } from "zustand/middleware";
import { LiveManager } from "../ui/services/liveManager";
import { ConnectionState } from "@/types";

type AudioStore = {
    connectionState: ConnectionState;
    error: string | null;
    isMuted: boolean;
    liveManagerInstance: LiveManager | null;
    connect: () => Promise<void>;
    toggleMute: () => void;
};

export const useAudioStore = create<AudioStore>()(
    devtools((set, get) => ({
        connectionState: ConnectionState.DISCONNECTED,
        liveManagerInstance: null,
        error: null,
        isMuted: false,
        toggleMute: ()=> {
            const state = get();
            const newState= !state.isMuted;
            set({isMuted: newState});
            state.liveManagerInstance?.setMute(newState);
        },
        connect: async() => {
            const state = get();
 
            if(state.connectionState === ConnectionState.CONNECTING || state.connectionState === ConnectionState.CONNECTED){
                return;
            }

            set({ error: null});

            // check permission
           
            try{
                await navigator.mediaDevices.getUserMedia({ audio: true })
            } catch {
              set({error: "Microphone permission denied"});
            }
            
            // create LiveManager (singleton)
            let manager = state.liveManagerInstance;
            if(!manager){
                manager = new LiveManager({
                    onStateChange: (state) => set({connectionState: state}),
                    onError: (err) => set({error: err}),
                });
                set({ liveManagerInstance: manager });            }
            
            // create session
            manager.startSession();
        },
    }))
);

