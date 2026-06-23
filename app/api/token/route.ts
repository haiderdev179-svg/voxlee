import { AuthToken, GoogleGenAI } from "@google/genai"; 

const geminiClient = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY})

export async function GET() {
    const expireTime = new Date(
        Date.now() + 30 * 60 * 1000, // Token valid for 30 mins

    ).toISOString();

    const token: AuthToken =
        await geminiClient.authTokens.create({
            config: {
                uses: 2,                    // Allow initial connect + 1 reconnect
                expireTime: expireTime, // Default is 30 mins
                newSessionExpireTime: new Date(
                    Date.now() + 30 * 60 * 1000, // Session lasts 30 mins, not 1 min
                ).toISOString(), // Default 1 minute in the future
                httpOptions: { apiVersion: "v1alpha" },
            },
        });
    return Response.json({token});
};