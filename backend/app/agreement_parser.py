"""Read the important details out of a client agreement (PDF or Word).

Agreements are free text, so this looks for the usual wording ("effective from", "for a period of",
"8.33% of the annual CTC", "within 30 days of the invoice", "replacement", GSTIN, PAN, e-mail
addresses ...). Everything it finds is only a suggestion: the person adding the client checks it.
"""
import re
from calendar import monthrange
from datetime import date

from app.resume_parser import extract_text_variants

# Our own company: never offered as the client's name or contact
OWN_COMPANY = re.compile(r"\bD\.?\s?M\.?\s?(?:&|and)\s?I\b|dmiteck|dmi\s+technolog", re.I)

MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], start=1)}
MONTH_NAME = r"(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)"
DATE_PATTERNS = [
    # 1st April 2026, 01 Apr, 2026, 1-Apr-2026
    re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?(?:\s+day\s+of)?[\s\-/.,]+{MONTH_NAME}[\s\-/.,]+(\d{{4}})\b", re.I),
    # April 1, 2026
    re.compile(rf"\b{MONTH_NAME}\s+(\d{{1,2}})(?:st|nd|rd|th)?,?\s+(\d{{4}})\b", re.I),
    # 2026-04-01
    re.compile(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b"),
    # 01/04/2026 or 01.04.2026 or 01-04-2026 (Indian day-first)
    re.compile(r"\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})\b"),
]
GSTIN = re.compile(r"\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b")
PAN = re.compile(r"\b[A-Z]{3}[PCHABGJLFT][A-Z]\d{4}[A-Z]\b")
EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
PHONE = re.compile(r"(?:\+?91[\s\-]?)?(?:\(?0?\d{2,4}\)?[\s\-]?)?\d{3,5}[\s\-]?\d{4,6}")
COMPANY = re.compile(
    r"\b([A-Z][A-Za-z0-9&.,'()\- ]{1,80}?\s(?:Private\s+Limited|Pvt\.?\s*Ltd\.?|Limited|Ltd\.?|LLP|Inc\.?|"
    r"Corporation|Corp\.?|Technologies|Solutions|Services|Systems|Consulting))\b"
)


def _to_date(match: re.Match, pattern_index: int) -> date | None:
    groups = match.groups()
    try:
        if pattern_index == 0:
            day, month, year = int(groups[0]), MONTHS[groups[1][:3].lower()], int(groups[2])
        elif pattern_index == 1:
            month, day, year = MONTHS[groups[0][:3].lower()], int(groups[1]), int(groups[2])
        elif pattern_index == 2:
            year, month, day = int(groups[0]), int(groups[1]), int(groups[2])
        else:
            day, month, year = int(groups[0]), int(groups[1]), int(groups[2])
        if not 2000 <= year <= 2100:
            return None
        return date(year, month, day)
    except (ValueError, KeyError):
        return None


def _dates_in(text: str) -> list[tuple[int, date]]:
    """(position, date) for every date written in the text, in order."""
    found = []
    for index, pattern in enumerate(DATE_PATTERNS):
        for match in pattern.finditer(text):
            value = _to_date(match, index)
            if value and not any(abs(pos - match.start()) < 4 for pos, _ in found):
                found.append((match.start(), value))
    return sorted(found)


def _date_after(text: str, keywords: str, window: int = 160) -> date | None:
    """The first date written shortly after one of the keywords."""
    for keyword in re.finditer(keywords, text, re.I):
        for position, value in _dates_in(text[keyword.end():keyword.end() + window]):
            return value
    return None


def _add_months(start: date, months: int) -> date:
    year, month = divmod(start.month - 1 + months, 12)
    year, month = start.year + year, month + 1
    return date(year, month, min(start.day, monthrange(year, month)[1]))


def _term_months(text: str) -> int | None:
    match = re.search(
        r"(?:period|term|tenure|duration|valid(?:ity)?)\D{0,40}?\b(\d{1,2}|one|two|three|six|twelve)\s*\(?\w*\)?\s*(year|month)s?",
        text, re.I)
    if not match:
        return None
    words = {"one": 1, "two": 2, "three": 3, "six": 6, "twelve": 12}
    count = words.get(match.group(1).lower()) or int(match.group(1))
    return count * 12 if match.group(2).lower() == "year" else count


def _clean_company(raw: str) -> str | None:
    name = re.sub(r"\s+", " ", raw).strip(" ,.(")
    name = re.sub(r"^(?:M/s\.?|Messrs\.?|and|between|the)\s+", "", name, flags=re.I)
    words = re.findall(r"[A-Za-z&]+", name)
    suffix_words = {"private", "limited", "pvt", "ltd", "llp", "inc", "corporation", "corp"}
    if len(name) <= 4 or OWN_COMPANY.search(name) or all(w.lower() in suffix_words for w in words):
        return None
    return name[:200]


def _client_name(text: str) -> str | None:
    """The other party of the agreement (never DM&I itself)."""
    head = text[:4000]
    between = re.search(r"\bbetween\b(.{0,900})", head, re.I | re.S)
    if between:
        for party in re.split(r"\s+and\s+", between.group(1)[:700]):
            if OWN_COMPANY.search(party[:120]):
                continue
            match = COMPANY.search(party)
            if match and (name := _clean_company(match.group(1))):
                return name
    for match in COMPANY.finditer(head):
        if name := _clean_company(match.group(1)):
            return name
    return None


def _address(text: str, client: str | None) -> str | None:
    start = text.find(client) if client else -1
    region = text[start:start + 900] if start >= 0 else text[:3000]
    match = re.search(
        r"(?:registered\s+office|corporate\s+office|office)\s+(?:is\s+)?(?:situated\s+|located\s+)?at\s*[:\-]?\s*(.{10,260}?)"
        r"(?:\(hereinafter|hereinafter|\.\s+[A-Z]|;|\bAND\b|\n\n)",
        region, re.I | re.S)
    if not match:
        return None
    return re.sub(r"\s+", " ", match.group(1)).strip(" ,.")[:500]


def _near(text: str, needle: str, value_pattern: re.Pattern) -> str | None:
    """Prefer the value written closest to the client's name (agreements list both parties)."""
    values = [(m.start(), m.group(0)) for m in value_pattern.finditer(text)]
    if not values:
        return None
    anchor = text.find(needle) if needle else -1
    if anchor < 0:
        return values[0][1]
    return min(values, key=lambda item: abs(item[0] - anchor))[1]


def _fee(text: str) -> float | None:
    for match in re.finditer(r"(\d{1,2}(?:\.\d{1,2})?)\s*%", text):
        around = text[max(0, match.start() - 220):match.end() + 220].lower()
        if any(word in around for word in ("fee", "charge", "commission", "ctc", "compensation", "salary", "remuneration")):
            value = float(match.group(1))
            if 0 < value <= 100 and "gst" not in text[max(0, match.start() - 25):match.start()].lower():
                return value
    return None


def _payment_terms(text: str) -> str | None:
    match = re.search(r"within\s+(\d{1,3})\s*(?:\(\w+\)\s*)?(?:calendar\s+|working\s+|business\s+)?days?\b(.{0,80})", text, re.I | re.S)
    if match:
        about = text[max(0, match.start() - 200):match.end()].lower()
        if any(word in about for word in ("invoice", "payment", "pay ", "paid", "remit")):
            tail = " of receipt of invoice" if "invoice" in about else ""
            return f"Within {match.group(1)} days{tail}"
    match = re.search(r"\bnet\s*(\d{1,3})\b", text, re.I)
    return f"Net {match.group(1)} days" if match else None


def _replacement(text: str) -> str | None:
    for keyword in re.finditer(r"replacement|free\s+replacement|guarantee\s+period|warranty\s+period", text, re.I):
        window = text[keyword.start():keyword.start() + 260]
        match = re.search(r"(\d{1,3})\s*(?:\(\w+\)\s*)?(days?|months?)", window, re.I)
        if match:
            unit = "days" if match.group(2).lower().startswith("day") else "months"
            return f"{match.group(1)} {unit}"
    return None


def _contact_kind(text: str) -> str | None:
    lower = text.lower()
    if any(word in lower for word in ("finance", "accounts", "account payable", "billing", "invoice", "payable")):
        return "FINANCE"
    if re.search(r"\b(?:spoc|hr|talent|recruit\w*|human\s+resources?|contact\s+person)\b", lower):
        return "SPOC"
    if any(word in lower for word in ("manager", "head", "director", "vp ", "vice president", "lead")):
        return "MANAGER"
    return None


PHONE_ONLY = re.compile(r"[\s+()\-\d,./]{8,40}")
LABELLED_NAME = re.compile(
    r"(?i:name|attn|attention|contact\s+person)\s*[:\-–]\s*"
    r"([A-Z][A-Za-z.']+(?:\s+[A-Z][A-Za-z.']+){0,3})"
    r"(?:\s*[,(–\-]\s*([A-Z][A-Za-z&/.' ]{2,60}?)\s*(?:[,)]|$))?"
)


def _contact_name(text: str, email: str) -> tuple[str | None, str | None]:
    """(name, designation) written next to an e-mail address."""
    label = LABELLED_NAME.search(text)
    if label:
        return label.group(1), (label.group(2) or "").strip() or None
    if email in text:
        words = re.findall(r"[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2}", text.split(email)[0])
        if words:
            return words[-1], None
    return None, None


def _contacts(lines: list[str]) -> list[dict]:
    contacts, seen = [], set()
    for index, line in enumerate(lines):
        for email in EMAIL.findall(line):
            if email.lower() in seen or OWN_COMPANY.search(email):
                continue
            seen.add(email.lower())
            # this contact's block: its own line plus up to two lines just before it that belong
            # to it (a PDF often wraps "Name: ..., Designation," onto the line above the e-mail)
            block = [line]
            previous = index - 1
            while (previous >= 0 and len(block) < 3 and not EMAIL.search(lines[previous])
                   and not PHONE_ONLY.fullmatch(lines[previous])):   # a lone phone line ends the contact above
                block.insert(0, lines[previous])
                previous -= 1
            text = " ".join(block)
            kind = _contact_kind(line) or _contact_kind(text) or "OTHER"
            name, designation = _contact_name(line, email)
            if not name:
                name, designation = _contact_name(text, email)
            after = lines[index + 1] if index + 1 < len(lines) else ""
            phone_match = (
                PHONE.search(line.replace(email, ""))
                or (PHONE.search(after) if PHONE_ONLY.fullmatch(after) else None)   # wrapped onto the next line
                or PHONE.search(" ".join(block[:-1]))
            )
            phone = re.sub(r"[^\d+]", "", phone_match.group(0)) if phone_match else None
            if phone and len(re.sub(r"\D", "", phone)) < 10:
                phone = None
            contacts.append({
                "contact_type": kind,
                "name": name or email.split("@")[0].replace(".", " ").title(),
                "designation": designation,
                "email": email,
                "phone": phone,
            })
    return contacts[:8]


def parse_agreement(filename: str, content: bytes) -> dict:
    variants = extract_text_variants(filename, content)
    lines = variants[0] if variants else []
    text = "\n".join(lines)
    if len(text.strip()) < 40:
        return {"readable": False}

    client = _client_name(text)
    # the date the contract runs from; only if none is written, the date it was signed
    start = _date_after(
        text, r"effective\s+(?:from|date|as\s+of|on)|commenc\w*|w\.?\s?e\.?\s?f\.?|with\s+effect\s+from|start\s+date"
    ) or _date_after(text, r"entered\s+into\s+(?:on|this)|made\s+(?:on|this)|dated|signed\s+on")
    if start is None:
        dates = _dates_in(text[:3000])
        start = dates[0][1] if dates else None
    end = _date_after(text, r"valid\s+(?:till|until|up\s*to)|expir\w*\s+(?:on|date)?|end\s+date|terminat\w*\s+on|till|until")
    months = _term_months(text)
    if end is None and start and months:
        end = _add_months(start, months)
    if end and start and end <= start:
        end = None

    gstin = _near(text, client or "", GSTIN)
    pan = gstin[2:12] if gstin else _near(text, client or "", PAN)
    return {
        "readable": True,
        "company_name": client,
        "address": _address(text, client),
        "contract_start": start.isoformat() if start else None,
        "contract_end": end.isoformat() if end else None,
        "contract_type": "FIXED_TERM" if end else None,
        "fee_percent": _fee(text),
        "payment_terms": _payment_terms(text),
        "replacement_period": _replacement(text),
        "gstin": gstin,
        "pan_number": pan,
        "contacts": _contacts(lines),
    }
