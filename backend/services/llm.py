import os
import google.generativeai as genai
from openai import OpenAI
from groq import AsyncGroq

from dotenv import load_dotenv
load_dotenv()

# Initialize variable but NOT the client yet
groq_client = None

def get_groq_client():
    global groq_client
    if groq_client is None:
        api_key = os.getenv("GROQ_API_KEY")
        if api_key:
            from groq import AsyncGroq
            groq_client = AsyncGroq(api_key=api_key)
            print(f"[LLM] Groq Client initialized with key: {api_key[:10]}...")
        else:
            print("[LLM] WARNING: GROQ_API_KEY is not set!")
    return groq_client

openai_client = None
if os.getenv("OPENAI_API_KEY"):
    openai_client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))

if os.getenv("GOOGLE_API_KEY"):
    genai.configure(api_key=os.getenv("GOOGLE_API_KEY"))

async def get_llm_response(text: str) -> str:
    """
    Get response from the configured LLM provider.
    """
    provider = os.getenv("LLM_PROVIDER", "groq").lower()
    print(f"[LLM] Request for '{text[:20]}...' using {provider}")
    
    try:
        if provider == "groq":
            client = get_groq_client()
            if not client:
                return "I'm sorry, the Groq API key is missing. Please add it to your .env file."
                
            print(f"[LLM] Sending to Groq (llama-3.1-8b-instant)...")
            chat_completion = await client.chat.completions.create(
                messages=[
                    {"role": "system", "content": "You are a helpful, friendly AI assistant. Keep responses very short (1-2 sentences)."},
                    {"role": "user", "content": text}
                ],
                model="llama-3.1-8b-instant",
            )
            return chat_completion.choices[0].message.content

        elif provider == "openai" and openai_client:
            response = openai_client.chat.completions.create(
                model="gpt-3.5-turbo",
                messages=[
                    {"role": "system", "content": "You are a helpful, friendly, and knowledgeable AI tutor and assistant. Keep your answers concise and conversational, suitable for voice interaction."},
                    {"role": "user", "content": text}
                ]
            )
            return response.choices[0].message.content

        elif provider == "gemini" and os.getenv("GOOGLE_API_KEY"):
            model = genai.GenerativeModel('gemini-pro')
            chat = model.start_chat(history=[
                 {"role": "user", "parts": ["You are a helpful, friendly, and knowledgeable AI tutor and assistant. Keep your answers concise and conversational, suitable for voice interaction."]},
                 {"role": "model", "parts": ["Understood. I will be concise, friendly, and helpful."]}
            ])
            response = chat.send_message(text)
            return response.text

        else:
            # Fallback message if provider is not configured or unavailable
            if provider == "groq" and not groq_client:
                return "I'm sorry, I'm having trouble connecting to Groq. Please check if the GROQ_API_KEY is properly set in the .env file."
            return f"I heard you say: '{text}'. This is a fallback response because the selected provider ({provider}) is not fully configured."

    except Exception as e:
        print(f"LLM Error: {e}")
        return "I'm sorry, I'm having trouble thinking right now."
