from dotenv import load_dotenv
load_dotenv()

import os
import shutil
from fastapi import FastAPI, UploadFile, File, HTTPException, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel
import logging

from services.audio import transcribe_audio, text_to_speech
from services.llm import get_llm_response

app = FastAPI(title="AI Voice Assistant Backend")

# CORS Setup - Allow everything for local dev
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Ensure temp directory exists
os.makedirs("temp", exist_ok=True)

class ChatRequest(BaseModel):
    message: str

@app.get("/")
async def root():
    return {"message": "AI Voice Assistant Backend is running"}

@app.post("/api/chat/audio")
async def chat_audio(file: UploadFile = File(...), text: str = Form(None)):
    """
    Receives an audio file (blob) and optional text transcription.
    Handles STT (if text not provided) -> LLM -> TTS.
    """
    print(f"\n[BACKEND] --- New Request Received ---")
    try:
        # Save uploaded file temporarily
        temp_input_path = f"temp/{file.filename}"
        with open(temp_input_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        
        print(f"[BACKEND] Audio file saved: {temp_input_path}")

        # 1. Speech to Text
        user_text = text
        if not user_text:
            print(f"[BACKEND] No text provided, running transcription...")
            user_text = await transcribe_audio(temp_input_path)
            print(f"[BACKEND] Transcription result: {user_text}")

        if not user_text:
            print(f"[BACKEND] No text detected, generating audio error response.")
            error_msg = "Sorry, I couldn't hear you."
            output_audio_path = f"temp/error_{os.path.basename(temp_input_path)}.mp3"
            await text_to_speech(error_msg, output_audio_path)
            import base64
            with open(output_audio_path, "rb") as audio_file:
                audio_base64 = base64.b64encode(audio_file.read()).decode('utf-8')
            return {"user_text": "", "ai_text": error_msg, "audio_base64": audio_base64}

        print(f"[BACKEND] User Text: {user_text}")

        # 2. LLM Processing
        print(f"[BACKEND] Fetching LLM response...")
        ai_response_text = await get_llm_response(user_text)
        print(f"[BACKEND] AI Response: {ai_response_text}")

        # 3. Text to Speech
        print(f"[BACKEND] Converting AI response to speech...")
        output_audio_path = f"temp/response_{os.path.basename(temp_input_path)}.mp3"
        await text_to_speech(ai_response_text, output_audio_path)
        
        # Base64 encode
        import base64
        with open(output_audio_path, "rb") as audio_file:
            audio_base64 = base64.b64encode(audio_file.read()).decode('utf-8')

        print(f"[BACKEND] Success! Sending response to frontend.")

        # Cleanup
        try:
            if os.path.exists(temp_input_path):
                os.remove(temp_input_path)
            if os.path.exists(output_audio_path):
                os.remove(output_audio_path)
        except Exception as cleanup_err:
            print(f"[BACKEND] Cleanup warning: {cleanup_err}")

        return {
            "user_text": user_text,
            "ai_text": ai_response_text,
            "audio_base64": audio_base64
        }

    except Exception as e:
        logger.error(f"Error processing audio: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))
