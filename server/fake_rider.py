import asyncio, json, sys, websockets

async def main(code):
    async with websockets.connect(f"ws://localhost:8000/ws/{code}/bot?name=Bot") as ws:
        while True:  # wait until the leader has a position
            leader = json.loads(await ws.recv())["members"][0]
            if "lat" in leader:
                break
        for step in range(60):  # move north about 33 m every 2 s
            await ws.send(json.dumps({"lat": leader["lat"] + step * 0.0003,
                                      "lng": leader["lng"], "status": "Driving"}))
            await asyncio.sleep(2)

asyncio.run(main(sys.argv[1]))
