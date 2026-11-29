import unittest

from navigator115.app import BodyLimitMiddleware


class BodyLimitTests(unittest.IsolatedAsyncioTestCase):
    async def run_request(self, chunks, headers=()):
        received, output = [], []

        async def app(scope, receive, send):
            while True:
                message = await receive()
                received.append(message.get("body", b""))
                if not message.get("more_body"):
                    break
            await send({"type": "http.response.start", "status": 204, "headers": []})

        async def receive():
            body = chunks.pop(0)
            return {"type": "http.request", "body": body, "more_body": bool(chunks)}

        async def send(message):
            output.append(message)

        await BodyLimitMiddleware(app, 10)({"type": "http", "method": "POST", "headers": headers}, receive, send)
        return output[0]["status"], received

    async def test_actual_bytes_without_declared_length_are_bounded(self):
        self.assertEqual(await self.run_request([b"123456", b"78901"]), (413, []))

    async def test_false_declared_length_does_not_bypass_limit(self):
        self.assertEqual(await self.run_request([b"12345678901"], [(b"content-length", b"1")]), (413, []))

    async def test_valid_body_is_replayed_without_corruption(self):
        self.assertEqual(await self.run_request([b"1234", b"567890"]), (204, [b"1234", b"567890"]))

    async def test_declared_oversize_rejected_before_body(self):
        self.assertEqual(await self.run_request([], [(b"content-length", b"11")]), (413, []))
