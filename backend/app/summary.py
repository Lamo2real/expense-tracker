"""The email on the 1st: what last month cost. It goes to the person it is about, and to nobody else.

Gmail keeps a copy of everything sent in the sender's mailbox, which is the owner's. The owner must not see
other people's costs. So each such mail is written down before it is sent, its copy (and any report that it
did not arrive) is deleted, and nothing more is sent to others while copies cannot be deleted.
"""

import html
import smtplib
import time
from datetime import date, timedelta
from typing import Any

from app import config, counts, loans, mail
from app.http import Request, route
from app.overview import due, price_at
from app.store import Item, db

DAYS = 5  # sent on the 1st; the days after are for what did not go through
SECONDS = 9  # no new mail after this, so that the answer comes before anything gives up
ROWS = 150  # the most lines in one mail; Gmail cuts long mails off
_KEEP = 70 * 86400
_COPIES = "SUMMARIES#COPIES"  # one item for each mail to another than the owner, for two weeks
_WATCH = 14 * 86400  # how long a report that it did not arrive is looked for
_FILED = 20 * 3600  # a copy not found after this long was never made
_STUCK = 3  # this many copies still there, and nothing more goes to others


@route("POST", "/api/summaries", auth=None)
def send_summaries(req: Request) -> dict[str, Any]:
    """Called once a day by a timer. Open to anyone, since it only ever sends what is due, once."""
    started = time.monotonic()
    today = counts.today()
    last = today.replace(day=1) - timedelta(days=1)
    month = f"{last:%Y-%m}"
    answer = {"sent": 0, "failed": 0, "left": 0}
    due_now = today.day <= DAYS and not db.get(f"SUMMARIES#{month}", "DONE")
    copies = db.query(_COPIES)
    # Reports that a mail did not arrive come later, so they are looked for now and then.
    sweep = any(not copy["gone"] for copy in copies) or bool(
        copies and db.put(_marker("SUMMARIES#SWEPT", 6 * 3600), if_absent=True)
    )
    if not due_now and not sweep:
        return answer
    if not db.put(_marker("SUMMARIES#LOCK", 25), if_absent=True):
        return answer | {"left": 1}  # someone else is at it, or a run broke off
    mail.check_ready()
    with mail.Outbox() as outbox:
        there = _delete_copies(outbox, copies)
        if due_now:
            there = _send_all(outbox, last, month, answer, there, started)
    # After trouble the lock stays until it runs out, so that calling again and again does nothing.
    if not there and not answer["failed"]:
        db.delete("SUMMARIES#LOCK", "RATE")
        if due_now and not answer["left"]:
            db.put({"pk": f"SUMMARIES#{month}", "sk": "DONE", "ttl": int(time.time()) + _KEEP})
    return answer | {"failed": answer["failed"] + there}


def _marker(pk: str, seconds: int) -> Item:
    return {"pk": pk, "sk": "RATE", "ttl": int(time.time()) + seconds}


def _delete_copies(outbox: mail.Outbox, copies: list[Item]) -> int:
    """Returns how many copies may still be in the sender's mailbox."""
    pending = [copy["sk"] for copy in copies if not copy["gone"]]
    removed = outbox.remove(pending, [copy["sk"] for copy in copies if copy["gone"]])
    there = 0
    for copy in copies:
        if copy["gone"]:
            continue
        if copy["sk"] in removed or (outbox.can_remove and time.time() - copy["at"] > _FILED):
            db.update(_COPIES, copy["sk"], {"gone": True})
        else:
            there += 1
    return there


def _send_all(
    outbox: mail.Outbox, last: date, month: str, answer: dict[str, int], there: int, started: float
) -> int:
    connected = True
    sender = config.gmail_user().strip().lower()
    for listed in db.query_users():
        if listed["status"] != "active" or listed["created"][:7] > month:
            continue
        pk, sk = f"U#{listed['id']}", f"SUMMARY#{month}"
        # The list holds no settings, so each profile is read: the choice and the language.
        user, sent = db.get_many([(pk, "PROFILE"), (pk, sk)])
        if sent or not user or user["status"] != "active" or user.get("summary") is False:
            continue
        private = user["role"] != "owner" and user["email"] != sender
        if private and not outbox.can_remove:
            answer["failed"] += 1
            continue
        if not connected or time.monotonic() - started > SECONDS or (private and there >= _STUCK):
            answer["left"] += 1
            continue
        # Marked first: two runs at once, or a crash halfway, must not send it twice.
        if not db.put({"pk": pk, "sk": sk, "ttl": int(time.time()) + _KEEP}, if_absent=True):
            continue
        copy = None
        try:
            lines = month_lines(pk, last.year, month)
            if not lines[0] and not lines[1]:
                continue
            letter = message(user, month, *lines)
            if private:  # written down first, so that it is looked for also if this run stops here
                copy = letter["Message-ID"]
                now = int(time.time())
                db.put({"pk": _COPIES, "sk": copy, "gone": False, "at": now, "ttl": now + _WATCH})
            outbox.send(letter)
            answer["sent"] += 1
        except Exception as error:  # one person's trouble must not stop the others
            print(f"summary failed: {type(error).__name__}")
            db.delete(pk, sk)
            answer["failed"] += 1
            connected = not isinstance(error, smtplib.SMTPServerDisconnected)
            refused = (smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused, smtplib.SMTPDataError)
            if copy and isinstance(error, refused):  # Gmail said no, so there is no copy to look for
                db.delete(_COPIES, copy)
                copy = None
        if copy:
            found = outbox.remove([copy])
            if not found and outbox.can_remove:
                time.sleep(2)  # Gmail can take a moment to file a copy
                found = outbox.remove([copy])
            if found:
                db.update(_COPIES, copy, {"gone": True})
            else:
                there += 1
    return there


def month_lines(pk: str, year: int, month: str) -> tuple[list[tuple], list[tuple]]:
    """(name, category or date, öre): what comes back every month, and what was bought once."""
    again = []
    for cost in db.query(pk, "REC#"):
        if amount := due(cost, month):
            every = price_at(cost, month)["every"]
            again.append((cost["name"], cost["category"], amount, every, 0))
    for loan in db.query(pk, "LOAN#"):
        if paid := sum(row["payment"] for row in loans.schedule(loan) if row["month"] == month):
            extra = sum(e["amount"] for e in loan.get("extras", []) if e["month"] == month)
            again.append((loan["name"], "loans", paid, 1, min(extra, paid)))
    again.sort(key=lambda line: -line[2])
    bought = [p for p in db.query(pk, f"BUY#{year}-") if p["date"][:7] == month]
    once = [(p["name"], p["date"], p["amount"]) for p in sorted(bought, key=lambda p: p["date"])]
    return again, once


def message(user: Item, month: str, again: list[tuple], once: list[tuple]):
    lang = user.get("lang") if user.get("lang") in _COPY else "sv"
    words = _COPY[lang]
    total = sum(line[2] for line in [*again, *once])
    name = words["months"][int(month[5:]) - 1]
    values = {"month": name, "year": month[:4], "total": money(total, lang)}
    subject = words["subject"].format(**values)

    def label(second: str) -> str:
        if second[:4].isdigit():  # a date
            return f"{int(second[8:10])} {words['months'][int(second[5:7]) - 1]}"
        return words["categories"].get(second, "")

    def note(second: str, every: int = 1, extra: int = 0) -> str:
        parts = [label(second)]
        if every > 1:
            parts.append(words["every"][every])
        if extra:
            parts.append(words["extra"].format(amount=money(extra, lang)))
        return " · ".join(parts)

    room = ROWS
    text = [subject, "", f"{words['total']}: {values['total']}"]
    blocks = []
    for title, lines in ((words["again"], again), (words["once"], once)):
        if not lines:
            continue
        shown, hidden = lines[:room], lines[room:]
        room -= len(shown)
        # A purchase need not have a name.
        rows = [
            (n or (words["bought"] if s[:4].isdigit() else label(s)), note(s, *more), money(a, lang))
            for n, s, a, *more in shown
        ]
        if hidden:
            rows.append(
                (words["more"].format(count=len(hidden)), "", money(sum(line[2] for line in hidden), lang))
            )
        sum_ = money(sum(line[2] for line in lines), lang)
        text += ["", f"{title}: {sum_}", *(f"- {n}: {a}" + (f" ({s})" if s else "") for n, s, a in rows)]
        blocks.append(_block(title, sum_, rows))
    text += ["", words["off"]]

    page = {key: html.escape(value) for key, value in values.items()}
    page |= {
        "subject": html.escape(subject),
        "preheader": html.escape(words["preheader"]),
        "label": html.escape(words["total"]),
        "off": html.escape(words["off"]),
        "blocks": "".join(blocks),
    }
    return mail.summary_message(user["email"], subject, lang, "\n".join(text) + "\n", page)


def money(ore: int, lang: str) -> str:
    """As the app writes it: "1 234 kr" or "1,234.50 kr"."""
    kronor, rest = divmod(ore, 100)
    whole = f"{kronor:,}"
    if lang == "sv":
        whole = whole.replace(",", "\N{NO-BREAK SPACE}")
    cents = f"{',' if lang == 'sv' else '.'}{rest:02}" if rest else ""
    return f"{whole}{cents}\N{NO-BREAK SPACE}kr"


_CELL = "padding:12px 0; border-top:1px solid #eadfce; font-size:16px; line-height:22px; color:#2b1d1a;"
_HEAD = "padding:0 0 8px; font-size:20px; font-weight:800; color:#2b1d1a; white-space:nowrap;"


def _block(title: str, sum_: str, rows: list[tuple]) -> str:
    e = html.escape
    lines = "".join(
        f'<tr><td class="ink line" style="{_CELL} word-break:break-word;">{e(n)}<br>'
        f'<span class="muted" style="font-size:13px; color:#6b5b54;">{e(s)}</span></td>'
        f'<td class="ink line" align="right" valign="top" style="{_CELL} padding-left:12px; font-weight:700; '
        f'white-space:nowrap;">{e(a)}</td></tr>'
        for n, s, a in rows
    )
    return (
        '<tr><td class="pad" style="padding:32px 24px 0;">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
        f'<tr><td class="ink" style="{_HEAD}">{e(title)}</td>'
        f'<td class="ink" align="right" style="{_HEAD}">{e(sum_)}</td></tr>{lines}</table></td></tr>'
    )


_COPY = {
    "sv": {
        "subject": "Din {month} i Kolla",
        "preheader": "Allt du betalade, på ett ställe.",
        "total": "Totalt",
        "again": "Varje månad",
        "once": "En gång",
        "bought": "Köp",
        "more": "{count} till",
        "every": {2: "varannan månad", 3: "var tredje månad", 6: "varje halvår", 12: "en gång om året"},
        "extra": "varav {amount} extra",
        "off": "Vill du inte ha det här mejlet? Öppna Kolla, gå till Profil och stäng av Månadsbrevet.",
        "months": [
            "januari",
            "februari",
            "mars",
            "april",
            "maj",
            "juni",
            "juli",
            "augusti",
            "september",
            "oktober",
            "november",
            "december",
        ],
        "categories": dict(
            home="Boende",
            electricity="El",
            water="Vatten",
            heating="Värme",
            loans="Lån",
            subscriptions="Abonnemang",
            food="Mat",
            transport="Resor",
            insurance="Försäkring",
            phone="Mobil och internet",
            health="Hälsa",
            family="Familj",
            fun="Nöje",
            savings="Sparande",
            other="Annat",
        ),
    },
    "en": {
        "subject": "Your {month} in Kolla",
        "preheader": "Everything you paid, in one place.",
        "total": "Total",
        "again": "Every month",
        "once": "Just once",
        "bought": "Purchase",
        "more": "{count} more",
        "every": {2: "every 2 months", 3: "every 3 months", 6: "every 6 months", 12: "once a year"},
        "extra": "{amount} of it extra",
        "off": "Don't want this email? Open Kolla, go to Profile and turn off the monthly email.",
        "months": [
            "January",
            "February",
            "March",
            "April",
            "May",
            "June",
            "July",
            "August",
            "September",
            "October",
            "November",
            "December",
        ],
        "categories": dict(
            home="Home",
            electricity="Electricity",
            water="Water",
            heating="Heating",
            loans="Loans",
            subscriptions="Subscriptions",
            food="Food",
            transport="Travel",
            insurance="Insurance",
            phone="Phone and internet",
            health="Health",
            family="Family",
            fun="Fun",
            savings="Savings",
            other="Other",
        ),
    },
}
