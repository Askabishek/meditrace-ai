# Meditrace AI (starter)

FastAPI + SQLite + JWT login + Groq + Streamlit. Five agents, all free to run.

## Setup (once)
```
python -m venv venv
venv\Scripts\activate          # Windows
source venv/bin/activate       # Mac/Linux
pip install -r requirements.txt
copy .env.example .env         # Mac/Linux: cp .env.example .env
```
Open `.env` and paste your Groq key (from console.groq.com).

## Run (two terminals, both inside this folder with venv active)
```
uvicorn app.main:app --reload
streamlit run ui/app.py
```
API docs: http://127.0.0.1:8000/docs

## Test
```
pytest
```

## Add a 6th agent
Add one entry to `AGENTS` in `app/agents.py`. Nothing else changes.
