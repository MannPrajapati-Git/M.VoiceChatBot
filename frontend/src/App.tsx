import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { Mic, Square, Loader2, Volume2, Instagram, Linkedin, Github } from "lucide-react";

interface Message {
  role: "user" | "assistant";
  text: string;
}

interface ChatResponse {
  user_text: string;
  ai_text: string;
  audio_base64?: string;
}

export default function App() {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [view, setView] = useState<"chat" | "about">("chat");

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<any>(null);
  const transcriptRef = useRef<string>(""); // ALWAYS current transcript

  const [interimText, setInterimText] = useState("");
  const silenceTimerRef = useRef<any>(null);

  /* ---------------- CLEANUP ON UNMOUNT ---------------- */
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current) {
        mediaRecorderRef.current.stop();
        mediaRecorderRef.current.stream
          ?.getTracks()
          .forEach(track => track.stop());
      }

      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
      }
      
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    };
  }, []);

  /* ---------------- START RECORDING ---------------- */
  const startRecording = async () => {
    if (isProcessing || isRecording || view === "about") return;
    
    // Reset transcripts
    setInterimText("");
    transcriptRef.current = "";

    try {
      // 1. Setup Live Speech Recognition (Web Speech API)
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        const recognition = new SpeechRecognition();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = "en-US";

        recognition.onresult = (event: any) => {
          let fullTranscript = "";
          for (let i = 0; i < event.results.length; ++i) {
            fullTranscript += event.results[i][0].transcript;
          }
          
          // Update both UI and the Ref (the Ref is for the logic)
          setInterimText(fullTranscript);
          transcriptRef.current = fullTranscript;

          // Automatic Silence Detection
          if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = setTimeout(() => {
            if (transcriptRef.current.trim().length > 0) {
              console.log("Silence detected. Stopping for AI response...");
              stopRecording();
            }
          }, 1500); // 1.5s pause = user is done
        };

        recognition.onerror = (event: any) => {
          console.error("Speech Recognition Error:", event.error);
        };

        recognition.start();
        recognitionRef.current = recognition;
      }

      // 2. Setup Audio Recording
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
      const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type)) || "audio/webm";

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });
        recorder.stream.getTracks().forEach(track => track.stop());

        // Use the REF to get the ACTUAL text, never blank.
        const finalTranscript = transcriptRef.current;
        console.log("Sending final transcript:", finalTranscript);
        await sendAudio(audioBlob, finalTranscript);
      };

      recorder.start();
      setIsRecording(true);
    } catch (err) {
      console.error("Mic error:", err);
    }
  };

  /* ---------------- STOP RECORDING ---------------- */
  const stopRecording = () => {
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
    
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
    }
    
    setIsRecording(false);
  };

  /* ---------------- SEND AUDIO TO BACKEND ---------------- */
  const sendAudio = async (audioBlob: Blob, transcribedText: string) => {
    if (!transcribedText.trim()) {
      console.warn("No text captured, skipping backend call.");
      return; 
    }
    
    setIsProcessing(true);
    setInterimText("");

    const formData = new FormData();
    const ext = audioBlob.type.includes("mp4") ? "m4a" : "webm";
    formData.append("file", audioBlob, `voice.${ext}`);
    formData.append("text", transcribedText);

    try {
      console.log("[FRONTEND] POSTING to /api/chat/audio...");
      const response = await axios.post("/api/chat/audio", formData, {
        timeout: 30000 // 30s timeout
      });
      console.log("[FRONTEND] RESPONSE received:", response.data);
      const data = response.data as ChatResponse;

      setMessages(prev => [
        ...prev,
        { role: "user", text: transcribedText },
        { role: "assistant", text: data.ai_text || "..." },
      ]);

      if (data.audio_base64) {
        console.log("[FRONTEND] Playing AI audio...");
        playAudio(data.audio_base64);
      } else {
        console.warn("[FRONTEND] No audio in response.");
        setIsProcessing(false);
      }
    } catch (error: any) {
      console.error("[FRONTEND] REQUEST FAILED:", error.message);
      if (error.response) {
        console.error("[FRONTEND] Server responded with:", error.response.status, error.response.data);
      }
      setIsProcessing(false);
    }
  };

  /* ---------------- PLAY AI AUDIO ---------------- */
  const playAudio = (base64: string) => {
    if (audioPlayerRef.current) audioPlayerRef.current.pause();

    const audio = new Audio(`data:audio/mp3;base64,${base64}`);
    audioPlayerRef.current = audio;

    setIsPlaying(true);
    setIsProcessing(false);

    audio.onended = () => {
      setIsPlaying(false);
      // Wait a moment then start listening again automatically
      setTimeout(() => {
        if (view === "chat") startRecording();
      }, 500);
    };

    audio.play().catch(e => {
      console.error("Audio playback failed:", e);
      setIsPlaying(false);
    });
  };

  /* ---------------- UI ---------------- */
  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col">

      {/* HEADER */}
      <header className="p-5 border-b border-slate-800 flex justify-between items-center bg-slate-950/50 backdrop-blur-md sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-purple-600 flex items-center justify-center">
            <Volume2 size={16} />
          </div>
          <h1 className="font-bold text-lg cursor-pointer" onClick={() => setView("chat")}>
            M.voice<span className="text-slate-400">ChatBot</span>
          </h1>
        </div>

        <nav className="flex items-center gap-6">
          <button 
            onClick={() => setView("chat")}
            className={`text-sm font-medium transition ${view === "chat" ? "text-purple-400" : "text-slate-400 hover:text-white"}`}
          >
            Chat
          </button>
          <button 
            onClick={() => setView("about")}
            className={`text-sm font-medium transition ${view === "about" ? "text-purple-400" : "text-slate-400 hover:text-white"}`}
          >
            About
          </button>
          
          <div className="h-4 w-[1px] bg-slate-800 mx-2" />

          {isPlaying ? (
            <span className="text-emerald-400 text-sm animate-pulse">
              Speaking
            </span>
          ) : isProcessing ? (
            <span className="text-amber-400 flex items-center gap-1 text-sm">
              <Loader2 size={14} className="animate-spin" /> Thinking
            </span>
          ) : (
            <span className="text-slate-400 text-sm">Ready</span>
          )}
        </nav>
      </header>

      {/* VIEW CONTENT */}
      {view === "chat" ? (
        <main className="flex-1 max-w-4xl mx-auto w-full p-4 overflow-y-auto space-y-5 pb-40">
          {messages.length === 0 && (
            <div className="h-[50vh] flex flex-col justify-center items-center text-slate-500">
              <Mic size={40} className="mb-3 opacity-50" />
              <p>Tap mic to start speaking</p>
            </div>
          )}

          {messages.map((m, i) => (
            <div
              key={i}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[80%] px-5 py-3 rounded-2xl text-sm
                ${m.role === "user"
                    ? "bg-purple-600 text-white"
                    : "bg-slate-900 text-slate-300 border border-slate-800"
                  }`}
              >
                {m.text}
              </div>
            </div>
          ))}

          {interimText && (
            <div className="flex justify-end">
              <div className="max-w-[80%] px-5 py-3 bg-purple-600/50 text-white rounded-2xl animate-pulse">
                {interimText}...
              </div>
            </div>
          )}

          {isProcessing && (
            <div className="flex">
              <div className="px-5 py-3 bg-slate-900 border border-slate-800 rounded-2xl">
                <span className="animate-pulse">Thinking •••</span>
              </div>
            </div>
          )}
        </main>
      ) : (
        <main className="flex-1 max-w-4xl mx-auto w-full p-8 md:p-12 overflow-y-auto">
          <div className="space-y-16 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-20">
            
            {/* PROJECT SECTION */}
            <section className="space-y-8">
              <div className="space-y-4">
                <h2 className="text-4xl font-extrabold text-white tracking-tight">About M.voiceChatBot</h2>
                <p className="text-slate-400 leading-relaxed text-lg">
                  M.voiceChatBot is an advanced AI-powered voice assistant designed to provide a seamless, 
                  human-like conversational experience. By combining real-time speech recognition, 
                  state-of-the-art Large Language Models, and realistic voice synthesis, this project 
                  bridges the gap between voice and intelligence.
                </p>
              </div>

              <div className="grid md:grid-cols-2 gap-6">
                <div className="p-6 rounded-2xl bg-slate-900/50 border border-slate-800 space-y-3">
                  <h3 className="font-semibold text-purple-400">The Mission</h3>
                  <p className="text-sm text-slate-400">
                    To create an accessible, fast, and intelligent interface where voice interaction 
                    feels as natural as talking to a friend.
                  </p>
                </div>
                <div className="p-6 rounded-2xl bg-slate-900/50 border border-slate-800 space-y-3">
                  <h3 className="font-semibold text-purple-400">The Technology</h3>
                  <p className="text-sm text-slate-400">
                    Built with React, FastAPI, and high-performance LLMs to ensure low-latency 
                    and highly contextual interactions.
                  </p>
                </div>
              </div>

              <div className="space-y-6">
                <h3 className="text-xl font-semibold text-white border-l-4 border-purple-600 pl-4">How it works</h3>
                <ul className="space-y-4">
                  {[
                    { title: "Listen", desc: "Captures audio via Web Speech API and converts it to text in real-time." },
                    { title: "Think", desc: "Processes your request using high-performance LLMs like Llama-3 (via Groq)." },
                    { title: "Speak", desc: "Generates a natural-sounding audio response and plays it back instantly." }
                  ].map((step, idx) => (
                    <li key={idx} className="flex gap-4">
                      <div className="flex-shrink-0 w-8 h-8 rounded-full bg-purple-600/20 text-purple-400 flex items-center justify-center text-sm font-bold border border-purple-600/30">
                        {idx + 1}
                      </div>
                      <div>
                        <span className="font-medium text-slate-200">{step.title}: </span>
                        <span className="text-slate-400 text-sm">{step.desc}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            <div className="h-px bg-slate-800" />

            {/* PROFILE SECTION */}
            <section className="space-y-10">
              <div className="flex flex-col md:flex-row gap-8 items-center md:items-start text-center md:text-left">
                <div className="flex-shrink-0 relative group">
                  <div className="absolute -inset-1 bg-gradient-to-r from-purple-600 to-emerald-500 rounded-full blur opacity-25 group-hover:opacity-50 transition duration-1000 group-hover:duration-200"></div>
                  <img 
                    src="/mann.png" 
                    alt="Mann Prajapati" 
                    className="relative w-40 h-40 rounded-full object-cover border-4 border-slate-900 shadow-2xl"
                  />
                </div>
                <div className="space-y-4 flex-1">
                  <div>
                    <h2 className="text-2xl font-bold text-slate-400 mb-1">About the Mind Behind the Project</h2>
                    <h3 className="text-4xl font-extrabold text-white tracking-tight">Mann Prajapati</h3>
                    <p className="text-xl text-purple-400 font-medium">MERN Stack Developer & AI Voice Interface Builder</p>
                  </div>
                  
                  <div className="flex justify-center md:justify-start gap-4 pt-2">
                    <a href="https://www.instagram.com/mannprajapati.ai/" target="_blank" rel="noopener noreferrer" className="p-2 bg-slate-900 rounded-lg hover:bg-slate-800 transition text-slate-400 hover:text-white border border-slate-800">
                      <Instagram size={20} />
                    </a>
                    <a href="https://www.linkedin.com/in/prajapatimann2502" target="_blank" rel="noopener noreferrer" className="p-2 bg-slate-900 rounded-lg hover:bg-slate-800 transition text-slate-400 hover:text-white border border-slate-800">
                      <Linkedin size={20} />
                    </a>
                    <a href="https://github.com/MannPrajapati-Git" target="_blank" rel="noopener noreferrer" className="p-2 bg-slate-900 rounded-lg hover:bg-slate-800 transition text-slate-400 hover:text-white border border-slate-800">
                      <Github size={20} />
                    </a>
                  </div>
                </div>
              </div>

              <div className="space-y-6 text-slate-400 leading-relaxed text-lg">
                <p>
                  M.voiceChatBot is designed and developed by <span className="text-white font-medium">Mann Prajapati</span>, 
                  a passionate developer focused on building intelligent, modern, and interactive AI-powered applications.
                </p>
                <p>
                  This project reflects Mann’s interest in combining web development, artificial intelligence, and voice technology 
                  to create a natural and seamless conversational experience between humans and machines.
                </p>
                <p>
                  Beyond just building functional software, Mann focuses on designing responsive interfaces, efficient backend architectures, 
                  and real-time AI interactions that deliver smooth and engaging user experiences.
                </p>
                <p>
                  M.voiceChatBot represents Mann’s exploration into the future of AI-powered voice assistants, 
                  where natural language, real-time processing, and modern web technologies come together to build smarter digital systems.
                </p>
              </div>
            </section>
            
            <footer className="pt-8 border-t border-slate-800 text-center">
              <p className="text-slate-500 text-sm">
                &copy; {new Date().getFullYear()} M.voiceChatBot • Designed & Developed by Mann Prajapati
              </p>
            </footer>
          </div>
        </main>
      )}

      {/* MIC BUTTON - Only show in Chat view */}
      {view === "chat" && (
        <div className="fixed bottom-10 left-1/2 -translate-x-1/2 z-20">
          <button
            onClick={isRecording ? stopRecording : startRecording}
            className={`w-20 h-20 rounded-full flex items-center justify-center transition shadow-2xl shadow-purple-900/20
            ${isRecording
                ? "bg-red-600 animate-pulse"
                : "bg-purple-600 hover:scale-105 hover:bg-purple-500"
              }`}
          >
            {isRecording ? <Square fill="currentColor" /> : <Mic size={32} />}
          </button>
        </div>
      )}
    </div>
  );
}
