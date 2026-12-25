"""Writes one unsigned shortcut for the iPhone: python3 scripts/shortcut.py <site> tap|bank <file>

It sends a payment to POST /api/waiting: the shop or title on the first line, the rest below, and the SHA-256
CloudFront asks for. The shape follows shortcuts built by hand in iOS 27.2. See make-shortcuts.sh.
"""

import plistlib
import sys
import uuid

KINDS = {
    "tap": ("Kolla", "WFWalletTransactionTrigger", ["Merchant", "Amount"]),
    "bank": ("Kolla-bank", "WFNotificationTrigger", ["Title", "Subtitle", "Body"]),
}
KEY_QUESTION = "Klistra in din nyckel från Kolla / Paste your key from Kolla"
BANK_QUESTION = "Vilken bankapp? / Which bank app?"
FILLED = "\ufffc"  # stands where a value goes


def new_id() -> str:
    return str(uuid.uuid4()).upper()


def output(name: str, action: str) -> dict:
    return {"Type": "ActionOutput", "OutputName": name, "OutputUUID": action}


def text(*parts: str | dict) -> dict:
    string, values = "", {}
    for part in parts:
        if isinstance(part, dict):
            values[f"{{{len(string)}, 1}}"] = part
            part = FILLED
        string += part
    return {
        "Value": {"string": string, "attachmentsByRange": values},
        "WFSerializationType": "WFTextTokenString",
    }


def value(item: dict) -> dict:
    return {"Value": item, "WFSerializationType": "WFTextTokenAttachment"}


def header(name: str, item: dict) -> dict:
    key = {"Value": {"string": name}, "WFSerializationType": "WFTextTokenString"}
    return {"WFItemType": 0, "WFKey": key, "WFValue": text(item)}


def action(name: str, **parameters) -> dict:
    return {
        "WFWorkflowActionIdentifier": f"is.workflow.actions.{name}",
        "WFWorkflowActionParameters": parameters,
    }


def shortcut(site: str, kind: str) -> dict:
    name, trigger, fields = KINDS[kind]
    key, payment, digest, trigger_id = new_id(), new_id(), new_id(), new_id()
    lines: list[str | dict] = []
    for field in fields:
        part = {"Type": "WFPropertyVariableAggrandizement", "PropertyName": field}
        lines += ["\n", {"Type": "TriggerOutput", "TriggerIdentifier": trigger, "Aggrandizements": [part]}]
    headers = [
        header("x-kolla-key", output("Key", key)),
        header("x-amz-content-sha256", output("Hash", digest)),
    ]
    questions = [
        {
            "ActionIndex": 0,
            "Category": "Parameter",
            "ParameterKey": "WFTextActionText",
            "DefaultValue": "",
            "Text": KEY_QUESTION,
        }
    ]
    settings = {}
    if kind == "bank":
        questions.append(
            {
                "Category": "Trigger",
                "TriggerUUID": trigger_id,
                "ParameterKey": "SelectedApps",
                "Text": BANK_QUESTION,
            }
        )
        settings["Conditions"] = {
            "Value": {
                "WFActionParameterFilterPrefix": 1,
                "WFActionParameterFilterTemplates": [],
                "WFContentPredicateBoundedDate": False,
            },
            "WFSerializationType": "WFContentPredicateTableTemplate",
        }
    return {
        "WFWorkflowName": name,
        "WFWorkflowTriggers": [
            {
                "WFTriggerIdentifier": trigger,
                "WFTriggerSerializedParameters": settings,
                "WFTriggerUUID": trigger_id,
            }
        ],
        "WFWorkflowActions": [
            action("gettext", UUID=key, CustomOutputName="Key", WFTextActionText=""),
            action("gettext", UUID=payment, CustomOutputName="Payment", WFTextActionText=text(*lines[1:])),
            action("hash", UUID=digest, WFHashType="SHA256", WFInput=value(output("Payment", payment))),
            action(
                "downloadurl",
                UUID=new_id(),
                WFURL=f"{site.rstrip('/')}/api/waiting?from={kind}",
                WFHTTPMethod="POST",
                WFHTTPBodyType="File",
                WFRequestVariable=value(output("Payment", payment)),
                ShowHeaders=True,
                WFHTTPHeaders={
                    "Value": {"WFDictionaryFieldValueItems": headers},
                    "WFSerializationType": "WFDictionaryFieldValue",
                },
            ),
        ],
        "WFWorkflowImportQuestions": questions,
        "WFWorkflowTypes": [],
        "WFQuickActionSurfaces": [],
        "WFWorkflowInputContentItemClasses": [],
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowHasOutputFallback": False,
        "WFWorkflowHasShortcutInputVariables": False,
        "WFWorkflowClientVersion": "5114.0.8.3",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowIcon": {"WFWorkflowIconGlyphNumber": 59845, "WFWorkflowIconStartColor": 1781542399},
    }


if __name__ == "__main__":
    site, kind, file = sys.argv[1:]
    with open(file, "wb") as target:
        plistlib.dump(shortcut(site, kind), target, fmt=plistlib.FMT_BINARY)
