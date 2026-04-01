import requests
import os
from pydub import AudioSegment
from pydub.generators import Sine

# 1. Generate a mock audio file (wav)
def create_mock_audio(filename="test_audio.wav"):
    # Generate 1 second of silence/sine wave
    audio = Sine(440).to_audio_segment(duration=1000)
    audio.export(filename, format="wav")
    print(f"Created mock audio: {filename}")
    return filename

# 2. Send to backend
def test_backend():
    url = "http://127.0.0.1:8000/api/chat/audio"
    filename = create_mock_audio()
    
    print(f"Sending {filename} to {url}...")
    try:
        with open(filename, 'rb') as f:
            files = {'file': (filename, f, 'audio/wav')}
            response = requests.post(url, files=files)
        
        print(f"Status Code: {response.status_code}")
        print(f"Response: {response.text}")
        
        if response.status_code == 200:
            print("[SUCCESS] Backend test SUCCESS")
        else:
            print("[FAILED] Backend test FAILED")
            
    except Exception as e:
        print(f"[ERROR] Connection Error: {e}")
    finally:
        if os.path.exists(filename):
            os.remove(filename)

if __name__ == "__main__":
    test_backend()
