
import { GoogleGenAI, Type } from "@google/genai";

export async function summarizeConversation(transcript: string): Promise<string> {
  const API_KEY = process.env.API_KEY; 
  if (!API_KEY || !transcript.trim()) return "No conversation data to summarize."; 

  const ai = new GoogleGenAI({ apiKey: API_KEY }); 

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview', 
      contents: `You are a gentle caretaker assistant. Provide a brief, comforting summary that helps a patient with dementia remember our chat. Use clear, concrete language (e.g., 'We talked about your cat' rather than 'Discussion of feline companionship'). 
      ${transcript}`, 
      config: {
        systemInstruction: "You are a gentle caretaker assistant. Start off with introducing yourself as Puck, the patient's dementia caregiver. Provide a brief, comforting summary that helps a patient with dementia remember our chat. Use clear, concrete language (e.g., 'We talked about your cat' rather than 'Discussion of feline companionship')."
      }
    }); 
    return response.text?.trim() || "Summary generation failed."
  } catch (error) {
    console.error("Summarization Error:", error)
    return "Error generating summary."
  }
}

export async function processDiarizedVisitorSession(patientName: string, transcript: string) {
  const API_KEY = process.env.API_KEY;
  if (!API_KEY) return null;

  const ai = new GoogleGenAI({ apiKey: API_KEY });

  try {
    console.log("%c[DIARIZATION INPUT]", "color: #3b82f6; font-weight: bold;", transcript);
    
    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-preview',
      contents: `
        Identify the speakers in this conversation transcript. 
        The 'Patient' is ${patientName}. 
        The 'Visitor' is the person interacting with ${patientName}.
        
        RAW DATA:
        ${transcript}
      `,
      config: {
        systemInstruction: `
          You are a memory-support linguist. Your goal is to separate a two-way conversation.
          1. ROLES: Only use "Patient" and "Visitor". 
          2. DIALOGUE: Attribute every line to one of these two.
          3. SUMMARY: Write a short, warm memory cue (max 12 words) that uses ${patientName}'s name.
          If the dialogue is too short to distinguish roles, still attempt to label based on context.
        `,
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            labeledTranscript: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  speaker: { type: Type.STRING },
                  text: { type: Type.STRING }
                }
              }
            },
            summary: { type: Type.STRING }
          },
          required: ["labeledTranscript", "summary"]
        }
      }
    });

    const text = response.text;
    console.log("%c[RAW AI RESPONSE]", "color: #8b5cf6; font-weight: bold;", text);
    
    if (!text) return null;
    return JSON.parse(text);
  } catch (error) {
    console.error("Diarization Error:", error);
    return null;
  }
}
