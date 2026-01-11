import React, { useEffect, useRef, useState } from 'react';
import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { UserData, TranscriptSegment, SessionLog } from '../types'; 
import { processDiarizedVisitorSession } from '../services/geminiService';

interface VisitorSessionProps {
  userData: UserData;
  onNavigateToDashboard: (session?: SessionLog, rawResponse?: unknown) => void;
}

// PCM Audio Utilities
function encode(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function decode(base64: string) {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
  return bytes;
}

export const VisitorSession: React.FC<VisitorSessionProps> = ({ userData, onNavigateToDashboard }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isCallActive, setIsCallActive] = useState(false);
  const [rawTranscripts, setRawTranscripts] = useState<{ text: string; id: string }[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  
  const sessionRef = useRef<any>(null);
  const inputAudioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const isSessionOpenRef = useRef(false);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  
  const currentInputRef = useRef('');
  const stitchBufferRef = useRef('');
  const stitchTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const callStartTimeRef = useRef<number | null>(null);

  useEffect(() => {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: true })
      .then((s) => {
        mediaStreamRef.current = s;
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch((err) => {
        console.error("Camera access failed", err);
        alert("Camera and Microphone are required for this experience.");
      });

    return () => {
      if (mediaStreamRef.current) mediaStreamRef.current.getTracks().forEach(t => t.stop());
      teardownAudioGraph();
      if (sessionRef.current) sessionRef.current.close();
      isSessionOpenRef.current = false;
      if (stitchTimeoutRef.current) clearTimeout(stitchTimeoutRef.current);
    };
  }, []);

  const formatDuration = (ms: number) => {
    const totalSeconds = Math.floor(ms / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}m ${seconds}s`;
  };

  const finalizeStitchedSegment = () => {
    const finalizedText = stitchBufferRef.current.trim();
    if (finalizedText) {
      console.log("%c[SEGMENT FINALIZED]", "color: #10b981; font-weight: bold; background: #ecfdf5; padding: 2px 4px; border-radius: 4px;", finalizedText);
      setRawTranscripts(prev => [...prev, { text: finalizedText, id: Math.random().toString() }]);
      stitchBufferRef.current = '';
    }
    if (stitchTimeoutRef.current) {
      clearTimeout(stitchTimeoutRef.current);
      stitchTimeoutRef.current = null;
    }
  };

  const teardownAudioGraph = () => {
    // Stop audio processing loop and release resources
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (sourceNodeRef.current) {
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    if (inputAudioContextRef.current) {
      inputAudioContextRef.current.close().catch(() => {});
      inputAudioContextRef.current = null;
    }
  };

  const toggleCall = async () => {
    if (isCallActive) {
      const durationMs = callStartTimeRef.current ? Date.now() - callStartTimeRef.current : 0;
      
      // Stop the session first
      if (sessionRef.current) sessionRef.current.close();
      isSessionOpenRef.current = false;
      teardownAudioGraph();
      setIsCallActive(false);
      setIsProcessing(true);

      // FORCE FLUSH: Ensure any pending text is included
      const lastFragment = currentInputRef.current.trim();
      let finalStitch = stitchBufferRef.current.trim();
      
      if (lastFragment) {
        finalStitch = finalStitch ? `${finalStitch} ${lastFragment}` : lastFragment;
      }

      // Consolidate all captured transcript lines including the forced flush
      const existingHistory = rawTranscripts.map(t => t.text);
      if (finalStitch) existingHistory.push(finalStitch);
      
      const fullRawText = existingHistory.join('\n');
      console.log("Submitting session for analysis. Total segments:", existingHistory.length);
      
      // Reset buffers
      currentInputRef.current = '';
      stitchBufferRef.current = '';
      if (stitchTimeoutRef.current) clearTimeout(stitchTimeoutRef.current);

      // Perform Diarization
      const result = await processDiarizedVisitorSession(userData.name, fullRawText);
      
      let newSession: SessionLog;
      if (result) {
        newSession = {
          id: Math.random().toString(36).substr(2, 9),
          date: new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
          title: `Visit with Visitor`,
          summary: result.summary,
          duration: formatDuration(durationMs),
          transcript: result.labeledTranscript.map((t: any) => ({
            text: t.text,
            role: t.speaker as any,
            id: Math.random().toString()
          }))
        };
      } else {
        // Fallback
        newSession = {
          id: Math.random().toString(36).substr(2, 9),
          date: new Date().toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
          title: `Visit (Undiarized)`,
          summary: "A visitor came to see you today.",
          duration: formatDuration(durationMs),
          transcript: existingHistory.map(text => ({ text, role: 'user', id: Math.random().toString() }))
        };
      }

      setIsProcessing(false);
      setShowSaved(true);
      
      // Save to backend
      try {
        const response = await fetch('http://localhost:5000/api/save-session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            summary: newSession.summary,
            transcript: newSession.transcript.map(t => ({
              speaker: t.role,
              text: t.text
            }))
          })
        });
        
        if (response.ok) {
          console.log('Session saved to database');
        }
      } catch (err) {
        console.error('Failed to save session:', err);
      }
    } else {
      startRecordingSession();
    }
  };

  const startRecordingSession = async () => {
    try {
      setRawTranscripts([]);
      stitchBufferRef.current = '';
      currentInputRef.current = '';
      
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const stream = (videoRef.current?.srcObject as MediaStream) || mediaStreamRef.current;
      if (!stream) return;

      const inputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      inputAudioContextRef.current = inputCtx;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-12-2025',
        callbacks: {
          onopen: () => {
            setIsCallActive(true);
            callStartTimeRef.current = Date.now();
            const source = inputCtx.createMediaStreamSource(stream);
            const scriptProcessor = inputCtx.createScriptProcessor(4096, 1, 1);

            sourceNodeRef.current = source;
            processorRef.current = scriptProcessor;
            isSessionOpenRef.current = true;
            
            scriptProcessor.onaudioprocess = (e) => {
              if (!isSessionOpenRef.current) return;
              const inputData = e.inputBuffer.getChannelData(0); 
              const int16 = new Int16Array(inputData.length);
              for (let i = 0; i < inputData.length; i++) int16[i] = inputData[i] * 32768;

              sessionPromise.then(s => {
                if (!isSessionOpenRef.current) return;
                try {
                  s.sendRealtimeInput({ 
                    media: { data: encode(new Uint8Array(int16.buffer)), mimeType: 'audio/pcm;rate=16000' } 
                  });
                } catch (err) {
                  // Avoid spamming errors if socket is closing/closed
                  console.warn('Skipped send on closed session', err);
                }
              });
            };
            
            source.connect(scriptProcessor);
            scriptProcessor.connect(inputCtx.destination);
          },
          onmessage: async (msg: LiveServerMessage) => {
            if (msg.serverContent?.inputTranscription) {
              currentInputRef.current += msg.serverContent.inputTranscription.text;
              // Reset the timer while the user is actively speaking
              if (stitchTimeoutRef.current) {
                clearTimeout(stitchTimeoutRef.current);
                stitchTimeoutRef.current = setTimeout(finalizeStitchedSegment, 1500);
              }
            }

            if (msg.serverContent?.turnComplete) {
              const segmentText = currentInputRef.current.trim();
              if (segmentText) {
                // Add to stitch buffer
                stitchBufferRef.current = stitchBufferRef.current 
                  ? `${stitchBufferRef.current} ${segmentText}` 
                  : segmentText;
                
                console.log("%c[STITCHING FRAGMENT]", "color: #3b82f6; font-style: italic;", segmentText);
                currentInputRef.current = '';

                // Start or reset the "Wait" timer (1s)
                if (stitchTimeoutRef.current) clearTimeout(stitchTimeoutRef.current);
                stitchTimeoutRef.current = setTimeout(finalizeStitchedSegment, 1500);
              }
            }
          },
          onclose: () => {
            isSessionOpenRef.current = false;
            teardownAudioGraph();
            setIsCallActive(false);
          },
          onerror: (e) => {
            console.error("Gemini Session Error:", e);
            isSessionOpenRef.current = false;
            teardownAudioGraph();
            setIsCallActive(false);
          },
        },
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          systemInstruction: `You are a silent observer for ${userData.name}. DO NOT GENERATE ANY AUDIO OUTPUT. Your only job is to process input transcription for diarization later. Be completely quiet.`
        }
      });

      sessionRef.current = await sessionPromise;
    } catch (err) {
      console.error("Failed to start Session:", err);
      alert("Failed to connect. Please check your API key.");
    }
  };

  return (
    <div className="fixed inset-0 bg-black overflow-hidden flex flex-col items-center justify-center">
      <video 
        ref={videoRef} 
        autoPlay 
        playsInline 
        muted 
        className="absolute inset-0 w-full h-full object-cover scale-x-[-1]" 
      />

      <div className={`absolute inset-0 transition-all duration-1000 ${isProcessing ? 'bg-slate-900/90 backdrop-blur-3xl' : 'bg-gradient-to-b from-black/60 via-transparent to-black/80'}`} />

      {isProcessing && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-white z-50">
          <div className="w-16 h-16 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mb-6" />
          <h2 className="text-2xl font-black tracking-tight mb-2">Analyzing Visit</h2>
          <p className="text-slate-400 font-medium">Identifying speakers and creating memory cues...</p>
        </div>
      )}

      {!isProcessing && (
        <div className="absolute top-8 inset-x-0 px-6 flex justify-end items-start pointer-events-none">
          <div className="bg-black/30 backdrop-blur-xl border border-white/10 px-5 py-2.5 rounded-full flex items-center gap-3">
            <span className={`w-2.5 h-2.5 rounded-full ${isCallActive ? 'bg-emerald-500 animate-pulse' : 'bg-slate-500'}`} />
            <span className="text-[10px] font-black text-white uppercase tracking-[0.2em]">
              {isCallActive ? 'Active Conversation' : 'Ready'}
            </span>
          </div>
        </div>
      )}

      {!isProcessing && (
        <div className="absolute bottom-12 inset-x-0 flex flex-col items-center gap-4 pointer-events-none">
          <p className={`text-[10px] font-black uppercase tracking-[0.4em] transition-opacity duration-500 ${isCallActive ? 'text-red-400' : 'text-emerald-400'}`}>
            {isCallActive ? 'End Conversation' : 'Begin Conversation'}
          </p>
          <button
            onClick={toggleCall}
            className={`w-24 h-24 md:w-28 md:h-28 rounded-full flex items-center justify-center shadow-2xl transition-all duration-700 transform active:scale-90 pointer-events-auto border-8 border-white/10 ${
              isCallActive 
                ? 'bg-red-500 rotate-[135deg] hover:bg-red-600 shadow-red-500/40' 
                : 'bg-emerald-500 hover:bg-emerald-600 shadow-emerald-500/40 hover:scale-105'
            }`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-12 w-12 text-white" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path>
              <circle cx="9" cy="7" r="4"></circle>
              <path d="M23 21v-2a4 4 0 0 0-3-3.87"></path>
              <path d="M16 3.13a4 4 0 0 1 0 7.75"></path>
            </svg>
          </button>
        </div>
      )}

      {isCallActive && (
        <div className="absolute inset-0 border-[16px] border-emerald-500/10 pointer-events-none animate-pulse" />
      )}
    </div>
  );
};
