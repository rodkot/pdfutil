"""Проверка PDF/A без правки документа с помощью закреплённой версии veraPDF CLI."""

import json
import os
import signal
import subprocess
import xml.etree.ElementTree as ET
from typing import Literal

from pydantic import BaseModel

from ..config import settings
from . import Context, Output, tool

Profile = Literal["1a", "1b", "2a", "2b", "2u", "3a", "3b", "3u", "4", "4e", "4f"]


class ValidateParams(BaseModel):
    profile: Profile = "2b"


def incomplete(profile: str, reason: str) -> dict:
    return dict(
        schemaVersion=1,
        profile=profile,
        validatorVersion=None,
        status="incomplete",
        reason=reason,
        counts=None,
        violations=[],
        truncated=False,
    )


def parse_report(data: bytes, profile: str) -> dict:
    """При отсутствии отчёта или прерванной проверке не подтверждаем соответствие. Кода завершения
    недостаточно.
    """
    result = incomplete(profile, "invalidReport")
    try:
        root = ET.fromstring(data)
        release = root.find("./buildInformation/releaseDetails[@id='core']")
        if release is not None:
            result["validatorVersion"] = release.get("version")
        summary = root.find("batchSummary")
        if summary is None or summary.get("totalJobs") != "1":
            return result
        for attribute, reason in [
            ("encrypted", "encrypted"),
            ("failedToParse", "unreadable"),
            ("outOfMemory", "memory"),
            ("veraExceptions", "validatorError"),
        ]:
            if int(summary.get(attribute, "0")):
                result["reason"] = reason
                return result
        reports = root.findall("./jobs/job/validationReport")
        if len(reports) != 1:
            return result
        report = reports[0]
        details = report.find("details")
        if (
            report.get("jobEndStatus") != "normal"
            or details is None
            or report.get("isCompliant") not in ("true", "false")
        ):
            return result
        counts = {
            key: int(details.attrib[key])
            for key in ("passedRules", "failedRules", "passedChecks", "failedChecks")
        }
        violations = []
        for rule in details.findall("rule[@status='failed']"):
            checks = rule.findall("check[@status='failed']")
            failed = int(rule.attrib["failedChecks"])
            violations.append(
                dict(
                    specification=rule.attrib["specification"],
                    clause=rule.attrib["clause"],
                    testNumber=rule.attrib["testNumber"],
                    description=rule.findtext("description", ""),
                    object=rule.findtext("object", ""),
                    failedChecks=failed,
                    truncated=failed > min(len(checks), 100),
                    checks=[
                        dict(context=c.findtext("context", ""), message=c.findtext("errorMessage", ""))
                        for c in checks[:100]
                    ],
                )
            )
        compliant = report.get("isCompliant") == "true"
        if (
            min(counts.values()) < 0
            or counts["failedRules"] != len(violations)
            or counts["failedChecks"] != sum(v["failedChecks"] for v in violations)
            or compliant != (counts["failedRules"] == 0)
        ):
            return result
        result.update(
            status="compliant" if compliant else "noncompliant",
            reason=None,
            counts=counts,
            violations=violations,
            truncated=any(v["truncated"] for v in violations),
        )
    except (ET.ParseError, KeyError, ValueError):
        pass
    return result


@tool("validatePdfa", "inspect", ValidateParams)
def validate_pdfa(ctx: Context) -> list[Output]:
    cfg = settings()
    profile = ctx.params.profile
    report = ctx.out("verapdf.xml")
    # У загруженных файлов нет расширения, без которого veraPDF молча пропускает их.
    command = [
        cfg.verapdf_path,
        "--format",
        "xml",
        "--flavour",
        profile,
        "--nonpdfext",
        "--maxfailures",
        "-1",
        "--maxfailuresdisplayed",
        "100",
        str(ctx.inputs[0].resolve()),
    ]
    env = {
        **os.environ,
        "JAVA_TOOL_OPTIONS": "-Xmx512m",
        "JAVA_OPTS": "-Xmx512m",
        "HOME": str(ctx.out_dir.resolve()),
    }
    try:
        with (
            report.open("wb") as output,
            subprocess.Popen(
                command,
                stdout=output,
                stderr=subprocess.DEVNULL,
                env=env,
                cwd=ctx.out_dir,
                start_new_session=True,
            ) as process,
        ):
            try:
                process.wait(timeout=cfg.validation_timeout)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
                result = incomplete(profile, "timeout")
            else:
                result = parse_report(report.read_bytes(), profile)
    except FileNotFoundError:
        result = incomplete(profile, "unavailable")
    except OSError:
        result = incomplete(profile, "validatorError")
    destination = ctx.out("validation.json")
    destination.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
    return [Output(destination, destination.name, "application/json")]
