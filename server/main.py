"""Vehicle Track POC server. In memory only: restarting clears all groups."""
import time
from fastapi import FastAPI, WebSocket, WebSocketDisconnect

app = FastAPI()
rooms = {}  # code -> {"members": {uid: data}, "sockets": {uid: ws}}


async def broadcast(room):
    msg = {"destination": room.get("destination"), "members": sorted(room["members"].values(), key=lambda m: not m.get("leader")), "now": time.time()}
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
    member = room["members"].setdefault(uid, {"id": uid})
    member.update(name=name[:20], online=True, leader=leader)
    try:
        await broadcast(room)
        while True:
            data = await ws.receive_json()
            if "voice" in data:  # relay a clip to everyone else, never stored
                clip = str(data["voice"])
                if len(clip) <= 500_000:
                    for other_id, other in list(room["sockets"].items()):
                        if other_id != uid:
                            try:
                                await other.send_json({"voice": clip, "from": member["name"]})
                            except Exception:
                                pass
                continue
            if "destination" in data:
                if member.get("leader"):  # only the leader picks the destination
                    d = data["destination"]
                    room["destination"] = {"name": str(d["name"])[:80],
                                           "lat": float(d["lat"]), "lng": float(d["lng"])}
                    await broadcast(room)
                continue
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
