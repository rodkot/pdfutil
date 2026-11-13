import os
import shutil
from pathlib import Path
from typing import get_args

import pytest

from pdfutil.config import settings
from pdfutil.tools.validate import Profile, parse_report

REPORT = (Path(__file__).parent / "fixtures/verapdf-2b.xml").read_bytes()


def test_real_report():
    r = parse_report(REPORT, "2b")
    assert r["status"] == "noncompliant"
    assert r["validatorVersion"] == "1.28.2"
    assert r["counts"]["failedRules"] == 3
    assert r["counts"]["failedChecks"] == 10
    assert r["violations"][0]["checks"][0]["message"]
    assert not r["truncated"]


@pytest.mark.parametrize("profile", get_args(Profile))
def test_success_all_profiles(profile):
    report = b"""<report><jobs><job><validationReport jobEndStatus="normal" isCompliant="true">
    <details passedRules="1" failedRules="0" passedChecks="5" failedChecks="0"/>
    </validationReport></job></jobs><batchSummary totalJobs="1"/></report>"""
    r = parse_report(report, profile)
    assert r["status"] == "compliant"
    assert r["profile"] == profile


@pytest.mark.parametrize(
    "report",
    [
        b"",
        b"<report/>",
        REPORT[:300],
        REPORT.replace(b'jobEndStatus="normal"', b'jobEndStatus="failed"'),
        REPORT.replace(b'isCompliant="false"', b'isCompliant="true"'),
        REPORT.replace(b'failedRules="3"', b'failedRules="4"'),
    ],
)
def test_incomplete_never_passes(report):
    assert parse_report(report, "2b")["status"] == "incomplete"


def test_truncated_and_unknown_rule():
    data = REPORT.replace(b'failedChecks="10"', b'failedChecks="102"').replace(
        b'failedChecks="8"', b'failedChecks="100"'
    )
    r = parse_report(data, "2b")
    assert r["status"] == "noncompliant"
    assert r["truncated"]
    assert len(r["violations"][0]["checks"]) == 8
    assert r["violations"][0]["description"]


def test_missing_cli_and_cleanup(call, scratch, monkeypatch):
    monkeypatch.setenv("PDFUTIL_VERAPDF_PATH", "/not-installed/verapdf")
    settings.cache_clear()
    r = call("validatePdfa", ["sample.pdf"])
    assert r.status_code == 200
    assert r.json()["reason"] == "unavailable"
    assert r.headers["cache-control"] == "no-store"
    assert list(scratch.iterdir()) == []


def test_invalid_profile(call):
    assert call("validatePdfa", ["sample.pdf"], {"profile": "--help"}).status_code == 422


def test_timeout(call, tmp_path, monkeypatch, scratch):
    script = tmp_path / "slow-verapdf"
    script.write_text("#!/bin/sh\nsleep 30\n")
    script.chmod(0o755)
    monkeypatch.setenv("PDFUTIL_VERAPDF_PATH", str(script))
    monkeypatch.setenv("PDFUTIL_VALIDATION_TIMEOUT", "0.05")
    settings.cache_clear()
    r = call("validatePdfa", ["sample.pdf"])
    assert r.json()["reason"] == "timeout"
    assert list(scratch.iterdir()) == []


@pytest.mark.skipif(
    not shutil.which(os.environ.get("PDFUTIL_VERAPDF_PATH", "verapdf")), reason="veraPDF required"
)
@pytest.mark.parametrize("profile", get_args(Profile))
def test_real_cli_all_profiles(call, profile, scratch):
    r = call("validatePdfa", ["sample.pdf"], {"profile": profile})
    assert r.status_code == 200
    assert r.json()["status"] == "noncompliant", r.text
    assert r.json()["violations"]
    assert list(scratch.iterdir()) == []


@pytest.mark.skipif(
    not shutil.which(os.environ.get("PDFUTIL_VERAPDF_PATH", "verapdf")), reason="veraPDF required"
)
def test_real_compliant_and_false_metadata_claim(call, scratch):
    import io

    import pikepdf

    valid = (Path(__file__).parent / "fixtures/pdfa-2b.pdf").read_bytes()
    assert call("validatePdfa", [("valid.pdf", valid)]).json()["status"] == "compliant"
    # Сохраняем декларацию PDF/A, но убираем обязательное описание условий вывода.
    with pikepdf.open(io.BytesIO(valid)) as pdf:
        del pdf.Root["/OutputIntents"]
        pdf.pages[0].Contents = pdf.make_stream(b"0 0 0 rg 0 0 10 10 re f")
        output = io.BytesIO()
        pdf.save(output)
    assert call("validatePdfa", [("false-claim.pdf", output.getvalue())]).json()["status"] == "noncompliant"
    assert list(scratch.iterdir()) == []


@pytest.mark.skipif(
    not shutil.which(os.environ.get("PDFUTIL_VERAPDF_PATH", "verapdf")), reason="veraPDF required"
)
def test_real_unreadable_and_encrypted(call):
    import io

    import pikepdf

    assert call("validatePdfa", [("broken.pdf", b"%PDF-1.7\nbroken")]).json()["status"] == "incomplete"
    with pikepdf.open(Path(__file__).parent / "fixtures/pdfa-2b.pdf") as pdf:
        output = io.BytesIO()
        pdf.save(output, encryption=pikepdf.Encryption(owner="owner", user="secret"))
    assert call("validatePdfa", [("locked.pdf", output.getvalue())]).json()["status"] == "incomplete"
