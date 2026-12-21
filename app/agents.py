import os
from dotenv import load_dotenv
from groq import Groq

load_dotenv()
MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

RULES = (
    " Use simple, clear language. You are not a doctor and cannot diagnose. "
    "Never give exact prescription doses. If anything sounds serious or urgent, "
    "tell the user to see a doctor or emergency service. "
    "End with one short line reminding them to confirm with a healthcare professional."
)

AGENTS = {
    "report_summarizer": {
        "title": "Report Summarizer",
        "hint": "Paste text from a medical report or lab result.",
        "prompt": "You summarize medical reports. List key findings, mark values that look "
                  "outside normal ranges, and explain each in plain words." + RULES,
    },
    "symptom_explainer": {
        "title": "Symptom Explainer",
        "hint": "Describe your symptoms, how long, and your age.",
        "prompt": "You explain possible common causes of symptoms, list warning signs that "
                  "need urgent care, and suggest sensible next steps." + RULES,
    },
    "medicine_info": {
        "title": "Medicine Info",
        "hint": "Enter a medicine name or ask about its use or side effects.",
        "prompt": "You explain what a medicine is used for, common side effects, and "
                  "important cautions or interactions." + RULES,
    },
    "lifestyle_coach": {
        "title": "Diet & Lifestyle Coach",
        "hint": "Share your goal or condition, e.g. 'low-salt diet for high BP'.",
        "prompt": "You give practical diet, exercise, and sleep suggestions suited to "
                  "Indian food habits unless told otherwise." + RULES,
    },
    "visit_prep": {
        "title": "Doctor Visit Prep",
        "hint": "Say what you are visiting the doctor for.",
        "prompt": "You prepare the user for a doctor visit: questions to ask, details to "
                  "mention, and documents to carry." + RULES,
    },
}


def run_agent(name: str, text: str) -> str:
    key = os.getenv("GROQ_API_KEY")
    if not key:
        raise RuntimeError("GROQ_API_KEY is missing. Add it to your .env file.")
    client = Groq(api_key=key)
    response = client.chat.completions.create(
        model=MODEL,
        messages=[
            {"role": "system", "content": AGENTS[name]["prompt"]},
            {"role": "user", "content": text},
        ],
        temperature=0.3,
        max_tokens=3000,
    )
    return response.choices[0].message.content
