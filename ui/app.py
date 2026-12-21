import os

import requests
import streamlit as st

API = os.getenv("API_URL", "https://meditrace-ai-7x6f.onrender.com").rstrip("/")
st.set_page_config(page_title="Meditrace AI", page_icon="🩺")
st.title("🩺 Meditrace AI")

if "token" not in st.session_state:
    st.session_state.token = None


def call(method, path, **kwargs):
    headers = {"Authorization": f"Bearer {st.session_state.token}"} if st.session_state.token else {}
    try:
        return requests.request(method, API + path, headers=headers, timeout=90, **kwargs)
    except (requests.exceptions.ConnectionError, requests.exceptions.Timeout):
        st.error("Cannot reach the backend. If it was idle, wait about a minute and try again.")
        st.stop()


def data(r):
    try:
        return r.json()
    except ValueError:
        return {"detail": f"Server not ready (status {r.status_code}). Wait a minute and try again."}


if not st.session_state.token:
    tab1, tab2 = st.tabs(["Login", "Register"])
    for tab, path, label in ((tab1, "/login", "Login"), (tab2, "/register", "Register")):
        with tab:
            email = st.text_input("Email", key=f"e{path}")
            pw = st.text_input("Password", type="password", key=f"p{path}")
            if st.button(label, key=f"b{path}"):
                r = call("POST", path, json={"email": email, "password": pw})
                if r.ok:
                    st.session_state.token = data(r)["token"]
                    st.rerun()
                else:
                    st.error(data(r).get("detail", "Something went wrong"))
    st.stop()

r = call("GET", "/agents")
if r.status_code in (401, 403):
    st.session_state.token = None
    st.rerun()
agents = data(r)
if not r.ok or not isinstance(agents, dict):
    st.error(agents.get("detail", "Could not load agents. Try again in a minute.") if isinstance(agents, dict) else "Could not load agents.")
    st.stop()

with st.sidebar:
    choice = st.radio("Choose an agent", list(agents), format_func=lambda k: agents[k]["title"])
    if st.button("Logout"):
        st.session_state.token = None
        st.rerun()

st.subheader(agents[choice]["title"])
text = st.text_area(agents[choice]["hint"], height=160)
if st.button("Ask"):
    with st.spinner("Thinking..."):
        r = call("POST", f"/agents/{choice}", json={"text": text})
    if r.ok:
        st.markdown(data(r)["answer"])
    else:
        st.error(data(r).get("detail", "Error"))

with st.expander("Your history"):
    history = data(call("GET", "/history"))
    for m in history if isinstance(history, list) else []:
        st.markdown(f"**{agents.get(m['agent'], {}).get('title', m['agent'])}**: {m['question']}")
        st.markdown(m["answer"])
        st.divider()
