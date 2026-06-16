import { INPUT_SAMPLE_RATE } from "@/lib/constants";

export function createPCMBlob(float32Array: Float32Array): string {
    const pcm16 = new Int16Array(float32Array.length);
    for (let i = 0; i < float32Array.length; i++) {
        const clamped = Math.max(-1, Math.min(1, float32Array[i]));
        pcm16[i] = clamped * 0x7fff;
    }
    const uint8 = new Uint8Array(pcm16.buffer);
    let binary = "";
    for (let i = 0; i < uint8.length; i++) {
        binary += String.fromCharCode(uint8[i]);
    }
    return btoa(binary);
}