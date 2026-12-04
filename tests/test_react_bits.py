"""Payload boundaries between Python rankings and the local React component."""
import json
import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch

import pandas as pd
from src import react_bits


class ReactBitsTests(unittest.TestCase):
    def test_editorial_chapters_reload_and_reject_duplicate_ids(self):
        lessons = react_bits.load_tutorial_lessons()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "lessons.json"
            with patch.object(react_bits, "LESSONS_PATH", path):
                path.write_text(json.dumps(lessons))
                self.assertEqual(react_bits.load_tutorial_lessons()[0]["title"], lessons[0]["title"])
                lessons[0]["title"] = "A new editable title"
                path.write_text(json.dumps(lessons))
                self.assertEqual(react_bits.load_tutorial_lessons()[0]["title"], "A new editable title")
                lessons.append(lessons[0])
                path.write_text(json.dumps(lessons))
                with self.assertRaisesRegex(ValueError, "unique"):
                    react_bits.load_tutorial_lessons()

    def test_ranked_payload_preserves_identity_and_serializes_finite_numbers(self):
        frame = pd.DataFrame([
            dict(clinic_id=str(i), metro="SF", name=f"Clinic {i}", specialty="Dental",
                 priority_score=i * 20, estimated_operatories=8, dynamic_gpus=float("inf"))
            for i in range(4)
        ])
        before = react_bits.clinic_payload(frame)
        self.assertEqual([row["name"] for row in before], ["Clinic 3", "Clinic 2", "Clinic 1"])
        self.assertEqual(before[0]["dynamic_gpus"], 0)
        json.dumps(before, allow_nan=False)
        frame.loc[frame.clinic_id == "2", "priority_score"] = 99
        after = react_bits.clinic_payload(frame)
        self.assertEqual(before[1]["id"], after[0]["id"])

    def test_wrapper_passes_payload_and_has_missing_bundle_fallback(self):
        frame = pd.DataFrame([dict(name="Example", priority_score=50)])
        with patch.object(react_bits, "_cards") as component:
            self.assertTrue(react_bits.render_deployment_cards(frame))
            self.assertEqual(component.call_args.kwargs["clinics"][0]["name"], "Example")
        with patch.object(react_bits, "_cards", None):
            self.assertFalse(react_bits.render_deployment_cards(frame))
