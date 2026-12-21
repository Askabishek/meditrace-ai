import requests
import streamlit as st

import os
API = os.getenv("API_URL", "https://meditrace-ai-7x6f.onrender.com")
st.set_page_config(page_title="Meditrace AI", page_icon="🩺")
st.title("🩺 Meditrace AI")

if "token" not in st.session_state:
    st.session_state.token = None


def call(method, path, **kwargs):
    headers = {"Authorization": f"Bearer {st.session_state.token}"} if st.session_state.token else {}
    try:
        return requests.request(method, API + path, headers=headers, timeout=60, **kwargs)
    except requests.exceptions.ConnectionError:
        st.error("Cannot reach the backend. Start it with: uvicorn app.main:app --reload")
        st.stop()


if not st.session_state.token:
    tab1, tab2 = st.tabs(["Login", "Register"])
    for tab, path, label in ((tab1, "/login", "Login"), (tab2, "/register", "Register")):
        with tab:
            email = st.text_input("Email", key=f"e{path}")
            pw = st.text_input("Password", type="password", key=f"p{path}")
            if st.button(label, key=f"b{path}"):
                r = call("POST", path, json={"email": email, "password": pw})
                if r.ok:
                    st.session_state.token = r.json()["token"]
                    st.rerun()
                else:
                    st.error(r.json().get("detail", "Something went wrong"))
    st.stop()

agents = call("GET", "/agents").json()
if not isinstance(agents, dict) or "detail" in agents:
    st.session_state.token = None
    st.rerun()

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
        st.markdown(r.json()["answer"])
    else:
        st.error(r.json().get("detail", "Error"))

with st.expander("Your history"):
    for m in call("GET", "/history").json():
        st.markdown(f"**{agents.get(m['agent'], {}).get('title', m['agent'])}**: {m['question']}")
        st.markdown(m["answer"])
        st.divider()
