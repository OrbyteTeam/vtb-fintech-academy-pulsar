import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from navigator115.app import create_app
from navigator115.core import Settings

ROOT = Path(__file__).resolve().parents[1]
CSV = b"external_id;number;date;amount;currency;counterparty;inn\ndemo-52;52;2026-11-20;150000.00;RUB;Synthetic;\n"


class ApiTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.app = create_app(Settings(Path(self.tmp.name), demo=True))
        self.server = TestClient(self.app)
        self.server.__enter__()
        self.connections = []
        self.officer = self.login("officer", "DemoOfficer2026!")
        self.client = self.login("client", "DemoClient2026!")
        self.client_id = next(x["id"] for x in self.officer.get("/api/clients").json() if x["username"] == "client")

    def tearDown(self):
        for c in self.connections:
            c.close()
        self.server.__exit__(None, None, None)
        self.tmp.cleanup()

    def login(self, username, password):
        client = TestClient(self.app)
        self.connections.append(client)
        response = client.post("/api/login", json={"username": username, "password": password}, headers={"X-Requested-With": "Navigator115"})
        self.assertEqual(response.status_code, 200, response.text)
        client.headers["X-CSRF-Token"] = response.json()["csrf"]
        return client

    def make_case(self, sent=True, mode="assisted"):
        data = {"client_id": self.client_id, "title": "Синтетическое тестовое дело", "legal_basis": "Демонстрационные условия обслуживания", "channel": "Ответ в приложении", "deadline": "2026-12-31", "mode": mode, "requirements": [{"label": "Договор №17", "doc_type": "contract", "contract_number": "17"}, {"label": "Акт за ноябрь", "doc_type": "act", "period_from": "2026-11-01", "period_to": "2026-11-30"}]}
        response = self.officer.post("/api/cases", json=data)
        self.assertEqual(response.status_code, 201, response.text)
        case_id = response.json()["id"]
        if sent:
            self.assertEqual(self.officer.post(f"/api/cases/{case_id}/transition", json={"status": "sent", "policy_ack": True}).status_code, 200)
        return case_id

    def upload(self, case_id, name="contract-17.txt", body=None):
        data = (ROOT / "examples" / name).read_bytes() if body is None else body
        return self.client.post(f"/api/cases/{case_id}/documents", files={"file": (name, data)})

    def case(self, case_id, client=None):
        return (client or self.officer).get(f"/api/cases/{case_id}").json()

    def test_auth_csrf_origin_and_roles(self):
        self.assertEqual(self.server.get("/api/cases").status_code, 401)
        case_id = self.make_case()
        no_csrf = TestClient(self.app)
        no_csrf.cookies.update(self.client.cookies)
        try:
            self.assertEqual(no_csrf.post(f"/api/cases/{case_id}/comments", json={"text": "Test"}).status_code, 403)
        finally:
            no_csrf.close()
        self.assertEqual(self.client.post(f"/api/cases/{case_id}/comments", json={"text": "Test"}, headers={"Origin": "https://evil.example"}).status_code, 403)
        self.assertEqual(self.client.post("/api/clients", json={"username": "new", "name": "New", "password": "StrongPassword2026!"}).status_code, 403)
        self.assertEqual(self.client.get("/api/metrics").status_code, 403)

    def test_edit_draft_and_reject_changes_after_publication(self):
        case_id = self.make_case(sent=False)
        case = self.case(case_id)
        data = {key: case[key] for key in ("title", "scenario", "mode", "legal_basis", "channel", "deadline")}
        data["channel"] = "Новый согласованный канал"
        self.assertEqual(self.officer.patch(f"/api/cases/{case_id}", json=data).status_code, 200)
        changed = self.case(case_id)
        self.assertIn(data["channel"], changed["request_text"])
        self.assertGreater(changed["revision"], case["revision"])
        self.officer.post(f"/api/cases/{case_id}/transition", json={"status": "sent", "policy_ack": True})
        self.assertEqual(self.officer.patch(f"/api/cases/{case_id}", json=data).status_code, 409)
        self.assertEqual(self.client.patch(f"/api/cases/{case_id}", json=data).status_code, 403)

    def test_close_requires_current_reviewed_revision(self):
        case_id = self.make_case()
        self.upload(case_id)
        revision = self.case(case_id)["revision"]
        self.client.post(f"/api/cases/{case_id}/transition", json={"status": "submitted"})
        url = f"/api/cases/{case_id}/transition"
        data = {"status": "closed", "text": "Документы рассмотрены"}
        self.assertEqual(self.officer.post(url, json=data).status_code, 422)
        self.assertEqual(self.officer.post(url, json={**data, "expected_revision": revision - 1}).status_code, 409)
        self.assertEqual(self.officer.post(url, json={**data, "expected_revision": revision}).status_code, 200)

    def test_login_attempt_limit_and_logout(self):
        for i in range(5):
            response = self.server.post("/api/login", json={"username": "unknown", "password": "wrong"}, headers={"X-Requested-With": "Navigator115"})
            self.assertEqual(response.status_code, 401)
        self.assertEqual(self.server.post("/api/login", json={"username": "unknown", "password": "wrong"}, headers={"X-Requested-With": "Navigator115"}).status_code, 429)
        self.assertEqual(self.client.post("/api/logout").status_code, 200)
        self.assertEqual(self.client.get("/api/me").status_code, 401)

    def test_cross_customer_and_bank_access(self):
        case_id = self.make_case()
        upload = self.upload(case_id).json()
        other = self.login("client2", "DemoClientTwo2026!")
        foreign = self.login("otherbank", "DemoOtherBank2026!")
        for client in (other, foreign):
            self.assertEqual(client.get(f"/api/cases/{case_id}").status_code, 404)
            self.assertEqual(client.get(f"/api/documents/{upload['id']}/download").status_code, 404)
            self.assertEqual(client.post(f"/api/cases/{case_id}/comments", json={"text": "Forbidden"}).status_code, 404)
            self.assertEqual(client.get("/api/cases").json(), [])
        self.assertEqual(foreign.get("/api/metrics").json()["cases"], 0)

    def test_draft_not_visible_to_customer(self):
        case_id = self.make_case(sent=False)
        self.assertEqual(self.client.get(f"/api/cases/{case_id}").status_code, 404)
        self.assertEqual(self.client.get("/api/cases").json(), [])
        self.assertEqual(self.client.get(f"/api/cases/{case_id}/request.docx").status_code, 404)

    def test_real_contents_and_closed_case(self):
        case_id = self.make_case()
        self.assertEqual(self.upload(case_id, "contract-17.pdf").status_code, 201)
        self.assertEqual(self.upload(case_id, "act-november.docx").status_code, 201)
        value = self.case(case_id)
        self.assertTrue(value["analysis"]["ready_for_review"])
        self.assertEqual(self.client.post(f"/api/cases/{case_id}/transition", json={"status": "submitted"}).status_code, 200)
        self.assertEqual(self.officer.post(f"/api/cases/{case_id}/transition", json={"status": "closed", "text": "Пакет рассмотрен сотрудником", "expected_revision": self.case(case_id)["revision"]}).status_code, 200)
        self.assertEqual(self.upload(case_id).status_code, 409)

    def test_wrong_period_and_followup_cycle(self):
        case_id = self.make_case()
        self.upload(case_id)
        self.upload(case_id, "act-wrong-period.docx")
        value = self.case(case_id)
        self.assertEqual(value["analysis"]["items"][1]["status"], "mismatch")
        self.client.post(f"/api/cases/{case_id}/transition", json={"status": "submitted"})
        text = self.officer.get(f"/api/cases/{case_id}/followup").json()["text"]
        self.assertIn("периода", text)
        self.assertEqual(self.officer.post(f"/api/cases/{case_id}/transition", json={"status": "needs_info", "text": text}).status_code, 200)
        self.assertEqual(self.client.post(f"/api/cases/{case_id}/transition", json={"status": "submitted"}).status_code, 200)
        self.assertEqual(self.officer.get("/api/metrics").json()["followups"], 1)

    def test_versions_and_stale_review(self):
        case_id = self.make_case()
        first = self.upload(case_id).json()
        value = self.case(case_id)
        req = value["requirements"][0]["id"]
        self.officer.post(f"/api/cases/{case_id}/reviews/{req}", json={"status": "matched", "comment": "Реквизиты проверены", "expected_revision": value["revision"]})
        self.assertTrue(self.case(case_id)["analysis"]["items"][0]["manual"])
        bad = b"This is a different document without the required facts."
        response = self.upload(case_id, "contract-17.txt", bad)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["version"], 2)
        value = self.case(case_id)
        self.assertFalse(value["analysis"]["items"][0]["manual"])
        self.assertFalse(value["analysis"]["ready_for_review"])
        self.assertEqual(self.officer.post(f"/api/cases/{case_id}/reviews/{req}", json={"status": "matched", "comment": "Устаревшая проверка", "expected_revision": value["revision"] - 1}).status_code, 409)
        self.assertEqual(sum(x["active"] for x in value["documents"]), 1)
        self.assertEqual(self.client.get(f"/api/documents/{first['id']}/download").status_code, 200)

    def test_duplicate_upload_does_not_create_version(self):
        case_id = self.make_case()
        first = self.upload(case_id).json()
        revision = self.case(case_id)["revision"]
        again = self.upload(case_id).json()
        self.assertEqual(first["id"], again["id"])
        self.assertTrue(again["duplicate"])
        self.assertEqual(self.case(case_id)["revision"], revision)

    def test_operations_import_link_and_idempotence(self):
        case_id = self.make_case(sent=False)
        url = f"/api/cases/{case_id}/operations"
        response = self.officer.post(url, files={"file": ("ops.csv", CSV)})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["added"], 1)
        self.assertEqual(self.officer.post(url, files={"file": ("ops.csv", CSV)}).json()["skipped"], 1)
        value = self.case(case_id)
        op_id = value["operations"][0]["id"]
        reqs = [{"label": "Договор", "doc_type": "contract", "operation_id": op_id}]
        self.assertEqual(self.officer.put(f"/api/cases/{case_id}/requirements", json=reqs).status_code, 200)
        self.officer.post(f"/api/cases/{case_id}/transition", json={"status": "sent", "policy_ack": True})
        doc_id = self.upload(case_id).json()["id"]
        self.assertEqual(self.case(case_id)["analysis"]["items"][0]["status"], "review")
        self.assertEqual(self.client.post(f"/api/documents/{doc_id}/links", json={"operation_id": op_id}).status_code, 200)
        self.assertTrue(self.case(case_id)["analysis"]["ready_for_review"])

    def test_foreign_operation_cannot_be_linked(self):
        first, second = self.make_case(), self.make_case()
        self.officer.post(f"/api/cases/{second}/operations", files={"file": ("ops.csv", CSV)})
        op_id = self.case(second)["operations"][0]["id"]
        doc_id = self.upload(first).json()["id"]
        self.assertEqual(self.client.post(f"/api/documents/{doc_id}/links", json={"operation_id": op_id}).status_code, 422)

    def test_csv_conflict_rolls_back(self):
        case_id = self.make_case()
        url = f"/api/cases/{case_id}/operations"
        self.officer.post(url, files={"file": ("ops.csv", CSV)})
        altered = CSV.replace(b"150000.00", b"150001.00")
        self.assertEqual(self.officer.post(url, files={"file": ("ops.csv", altered)}).status_code, 409)
        self.assertEqual(self.case(case_id)["operations"][0]["amount"], "150000.00")

    def test_internal_comments_hidden(self):
        case_id = self.make_case()
        self.officer.post(f"/api/cases/{case_id}/comments", json={"text": "INTERNAL_ONLY", "internal": True})
        self.officer.post(f"/api/cases/{case_id}/comments", json={"text": "PUBLIC_NOTE", "internal": False})
        value = self.case(case_id, self.client)
        self.assertNotIn("INTERNAL_ONLY", json.dumps(value))
        self.assertIn("PUBLIC_NOTE", json.dumps(value))
        self.assertEqual(value["events"], [])

    def test_filename_not_trusted_and_audit_no_text(self):
        case_id = self.make_case()
        text = "ПОЯСНЕНИЕ\nSECRET_DOCUMENT_CONTENT. Компания занимается поставками.".encode()
        result = self.upload(case_id, "../../contract-17.txt", text)
        self.assertEqual(result.status_code, 201)
        value = self.case(case_id)
        self.assertEqual(value["documents"][0]["name"], "contract-17.txt")
        self.assertNotEqual(value["analysis"]["items"][0]["status"], "matched")
        self.assertNotIn("SECRET_DOCUMENT_CONTENT", json.dumps(value["events"]))

    def test_fake_file_is_rejected(self):
        case_id = self.make_case()
        self.assertEqual(self.upload(case_id, "fake.pdf", b"not a pdf").status_code, 422)
        self.assertEqual(self.upload(case_id, "app.exe", b"MZ").status_code, 422)

    def test_constructor_docx_and_guard(self):
        case_id = self.make_case(sent=False)
        response = self.officer.get(f"/api/cases/{case_id}/request.docx")
        self.assertEqual(response.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(response.content)) as z:
            self.assertIn("Договор №17", z.read("word/document.xml").decode())
        value = self.officer.post("/api/guard", json={"text": "Мы направили сведения о ваших операциях в Росфинмониторинг."}).json()
        self.assertTrue(value["blocked"])
        self.assertEqual(self.officer.post(f"/api/cases/{case_id}/transition", json={"status": "sent"}).status_code, 422)

    def test_work_timer_pause_and_long_gap(self):
        case_id = self.make_case()
        with patch("navigator115.app.now", return_value=1000):
            session_id = self.officer.post(f"/api/cases/{case_id}/work/start").json()["id"]
        with patch("navigator115.app.now", return_value=1010):
            self.assertEqual(self.officer.post(f"/api/work/{session_id}/heartbeat", json={"active": True}).json()["seconds"], 10)
        with patch("navigator115.app.now", return_value=1020):
            self.assertEqual(self.officer.post(f"/api/work/{session_id}/heartbeat", json={"active": False}).json()["seconds"], 10)
        with patch("navigator115.app.now", return_value=1200):
            self.assertEqual(self.officer.post(f"/api/work/{session_id}/stop", json={"active": True}).json()["seconds"], 10)

    def test_finance_no_fake_measurements(self):
        value = self.officer.get("/api/metrics").json()
        self.assertEqual(value["forecast"]["basis"], "insufficient")
        self.assertIsNone(value["forecast"]["annual_benefit"])
        data = {"annual_cases": 5000, "hourly_cost": "1400", "baseline_minutes": "25", "assisted_minutes": "10", "use_assumptions": True, "license": "500000", "infrastructure": "200000", "internal_support": "100000", "integration": "300000"}
        response = self.officer.put("/api/metrics/settings", json=data)
        self.assertEqual(response.status_code, 200, response.text)
        value = response.json()["forecast"]
        self.assertEqual(value["basis"], "assumptions")
        self.assertEqual(value["annual_benefit"], 1750000)
        self.assertEqual(value["first_year_cost"], 1100000)
        self.assertEqual(value["first_year_net"], 650000)
        self.assertAlmostEqual(value["roi"], 0.5909)
        data["assisted_minutes"] = "30"
        value = self.officer.put("/api/metrics/settings", json=data).json()["forecast"]
        self.assertLess(value["annual_benefit"], 0)
        self.assertIsNone(value["payback_months"])

    def test_demo_case_and_manual_mode(self):
        demo = self.officer.post("/api/demo/case")
        self.assertEqual(demo.status_code, 201, demo.text)
        value = self.case(demo.json()["id"])
        self.assertEqual(len(value["operations"]), 1)
        self.assertTrue(all(x["operation_id"] for x in value["requirements"]))
        manual = self.make_case(mode="manual")
        self.assertTrue(self.case(manual)["analysis"]["disabled"])

    def test_bad_period_and_foreign_client_rejected(self):
        case_id = self.make_case(sent=False)
        req = [{"label": "Акт", "doc_type": "act", "period_from": "2026-12-01", "period_to": "2026-11-01"}]
        self.assertEqual(self.officer.put(f"/api/cases/{case_id}/requirements", json=req).status_code, 422)

    def test_export_and_security_headers(self):
        response = self.officer.get("/api/metrics/export.csv")
        self.assertEqual(response.status_code, 200)
        self.assertIn("insufficient", response.text)
        response = self.client.get("/api/me")
        self.assertEqual(response.headers["cache-control"], "no-store")
        self.assertEqual(response.headers["x-content-type-options"], "nosniff")
        self.assertNotIn("password", response.json())


if __name__ == "__main__":
    unittest.main()
