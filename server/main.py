"""Vehicle Track POC server. In memory only: restarting clears all groups."""
import time
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

app = FastAPI()
rooms = {}  # code -> {"members": {uid: data}, "sockets": {uid: ws}}


async def broadcast(room):
    # False sorts before True, so the leader comes first
    members = sorted(room["members"].values(), key=lambda m: not m.get("leader"))
    msg = {"members": members, "now": time.time()}
    for ws in list(room["sockets"].values()):
        try:
            await ws.send_json(msg)
        except Exception:
            pass  # that client's own handler cleans up


@app.websocket("/ws/{code}/{uid}")
async def track(ws: WebSocket, code: str, uid: str, name: str = "Rider", leader: bool = False):
    await ws.accept()
    room = rooms.setdefault(code.upper(), {"members": {}, "sockets": {}})
    room["sockets"][uid] = ws
    # dicts keep insertion order, so the first member stays the leader
    member = room["members"].setdefault(uid, {"id": uid})
    member.update(name=name[:20], online=True, leader=leader)
    try:
        await broadcast(room)
        while True:
            data = await ws.receive_json()
            print(uid, data["lat"], data["lng"])
            member.update(
                lat=float(data["lat"]), lng=float(data["lng"]),
                status=str(data.get("status", ""))[:20], seen=time.time(),
            )
            await broadcast(room)
    except WebSocketDisconnect:
        pass
    finally:
        if room["sockets"].get(uid) is ws:
            del room["sockets"][uid]
            member["online"] = False  # keep last known position
            await broadcast(room)
