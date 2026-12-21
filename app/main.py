from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select

from .agents import AGENTS, run_agent
from .auth import current_user, hash_password, make_token, verify_password
from .db import Message, User, get_session, init_db


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(title="Meditrace AI", lifespan=lifespan)


class Credentials(BaseModel):
    email: str
    password: str


class Question(BaseModel):
    text: str


@app.post("/register")
def register(data: Credentials, session: Session = Depends(get_session)):
    email = data.email.strip().lower()
    if len(data.password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")
    if session.exec(select(User).where(User.email == email)).first():
        raise HTTPException(400, "Email already registered")
    user = User(email=email, password_hash=hash_password(data.password))
    session.add(user)
    session.commit()
    session.refresh(user)
    return {"token": make_token(user.id)}


@app.post("/login")
def login(data: Credentials, session: Session = Depends(get_session)):
    email = data.email.strip().lower()
    user = session.exec(select(User).where(User.email == email)).first()
    if not user or not verify_password(data.password, user.password_hash):
        raise HTTPException(401, "Wrong email or password")
    return {"token": make_token(user.id)}


@app.get("/agents")
def list_agents(user: User = Depends(current_user)):
    return {k: {"title": v["title"], "hint": v["hint"]} for k, v in AGENTS.items()}


@app.post("/agents/{name}")
def ask_agent(
    name: str,
    q: Question,
    user: User = Depends(current_user),
    session: Session = Depends(get_session),
):
    if name not in AGENTS:
        raise HTTPException(404, "Unknown agent")
    if not q.text.strip():
        raise HTTPException(400, "Question is empty")
    try:
        answer = run_agent(name, q.text)
    except Exception as e:
        raise HTTPException(502, f"AI error: {e}")
    session.add(Message(user_id=user.id, agent=name, question=q.text, answer=answer))
    session.commit()
    return {"answer": answer}


@app.get("/history")
def history(user: User = Depends(current_user), session: Session = Depends(get_session)):
    rows = session.exec(
        select(Message).where(Message.user_id == user.id).order_by(Message.id.desc()).limit(50)
    ).all()
    return [
        {"agent": m.agent, "question": m.question, "answer": m.answer, "time": m.created_at.isoformat()}
        for m in rows
    ]
