import os
import speech_recognition as sr
from gtts import gTTS
from pydub import AudioSegment
import imageio_ffmpeg

AudioSegment.converter = imageio_ffmpeg.get_ffmpeg_exe()

async def transcribe_audio(file_path: str) -> str:
    """
    Transcribes audio file to text using SpeechRecognition (Google Web Speech API).
    Handles conversion to WAV if necessary.
    """
    recognizer = sr.Recognizer()
    
    # Convert audio to wav if needed (SpeechRecognition prefers wav)
    wav_path = file_path
    if not file_path.endswith(".wav"):
        try:
            print(f"[AUDIO] Converting {file_path} to WAV...")
            audio = AudioSegment.from_file(file_path)
            wav_path = file_path + ".wav"
            audio.export(wav_path, format="wav")
            print(f"[AUDIO] Conversion successful: {wav_path}")
        except Exception as e:
            print(f"[AUDIO] Error converting audio: {e}")
            # If conversion fails, try proceeding with original file, likely fail if not wav/aiff
            return ""

    try:
        with sr.AudioFile(wav_path) as source:
            print(f"[AUDIO] Recording audio data from WAV...")
            audio_data = recognizer.record(source)
            # recognize_google is free but has limits. Good for MVP.
            print(f"[AUDIO] Requesting Google Speech Recognition...")
            text = recognizer.recognize_google(audio_data)
            return text
    except sr.UnknownValueError:
        print(f"[AUDIO] Google Speech Recognition: No speech detected.")
        return ""
    except sr.RequestError as e:
        print(f"[AUDIO] Google Speech Recognition: Request Error; {e}")
        return ""
    finally:
        # Cleanup converted wav if we created it
        if wav_path != file_path and os.path.exists(wav_path):
            os.remove(wav_path)

async def text_to_speech(text: str, output_path: str):
    """
    Converts text to speech using gTTS and saves to output_path.
    """
    try:
        tts = gTTS(text=text, lang='en')
        tts.save(output_path)
    except Exception as e:
        print(f"Error in TTS: {e}")
        raise
