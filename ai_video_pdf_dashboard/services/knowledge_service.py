import json
import os
import re
import uuid
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Dict, List, Tuple


SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")
NON_WORD_RE = re.compile(r"[^a-z0-9]+")


def _sentences(text: str) -> List[str]:
    text = re.sub(r"\s+", " ", (text or "").strip())
    if not text:
        return []
    return [part.strip() for part in SENTENCE_SPLIT_RE.split(text) if len(part.strip()) > 20]


def _slug(value: str) -> str:
    value = NON_WORD_RE.sub("_", value.lower()).strip("_")
    return value or "unknown"


def _topic_from_sentence(sentence: str) -> str:
    tokens = [token for token in re.findall(r"[A-Za-z0-9]+", sentence.lower()) if len(token) > 3]
    return "_".join(tokens[:4]) or "general_statement"


def _is_noise(sentence: str) -> bool:
    lowered = sentence.lower().strip()
    noise_markers = [
        "hello", "hi ", "thanks", "thank you", "wow", "haha", "um ", "uh ",
        "i was thinking", "let's begin", "good morning", "good evening"
    ]
    if len(lowered) < 25:
        return True
    if any(marker in lowered for marker in noise_markers):
        return True
    if lowered.endswith("?"):
        return True
    return False


def _knowledge_type(sentence: str) -> str:
    lowered = sentence.lower()
    if "if " in lowered and " then " in lowered:
        return "Rule"
    if any(marker in lowered for marker in [" causes ", " leads to ", " results in ", " due to ", " reduces ", " improves "]):
        return "Causal"
    if any(marker in lowered for marker in [" is a ", " is an ", " refers to ", " is the process of "]):
        return "Definition"
    if any(marker in lowered for marker in ["i think", "i believe", "in my experience", "honestly", "we believe"]):
        return "Opinion"
    if any(marker in lowered for marker in ["should", "must", "need to", "ought to"]):
        return "Rule"
    if any(marker in lowered for marker in ["according to", "research shows", "uses", "contains", "includes"]):
        return "Fact"
    return "Claim"


def _normalize_fragment(value: str) -> str:
    value = NON_WORD_RE.sub("_", value.lower()).strip("_")
    return value or "unspecified"


def _predicate(sentence: str, knowledge_type: str, source_label: str) -> str:
    lowered = sentence.lower().strip()

    causal_patterns: List[Tuple[str, str]] = [
        (" causes ", "causes"),
        (" leads to ", "causes"),
        (" results in ", "causes"),
        (" reduces ", "reduces"),
        (" improves ", "improves"),
    ]
    for marker, predicate_name in causal_patterns:
        if marker in lowered:
            left, right = lowered.split(marker, 1)
            return f"{predicate_name}({_normalize_fragment(left)}, {_normalize_fragment(right)})"

    if knowledge_type == "Rule" and "if " in lowered and " then " in lowered:
        condition = lowered.split("if ", 1)[1].split(" then ", 1)[0]
        outcome = lowered.split(" then ", 1)[1]
        return f"rule({_normalize_fragment(condition)}, {_normalize_fragment(outcome)})"

    if knowledge_type == "Definition":
        for marker in [" is a ", " is an ", " refers to ", " is the process of "]:
            if marker in lowered:
                left, right = lowered.split(marker, 1)
                return f"definition({_normalize_fragment(left)}, {_normalize_fragment(right)})"

    if knowledge_type == "Opinion":
        return f"opinion({_normalize_fragment(source_label)}, {_normalize_fragment(sentence)})"

    topic = _topic_from_sentence(sentence)
    return f"states({_normalize_fragment(topic)}, {_normalize_fragment(sentence)})"


def _confidence(knowledge_type: str) -> float:
    return {
        "Fact": 0.82,
        "Definition": 0.86,
        "Claim": 0.72,
        "Opinion": 0.64,
        "Causal": 0.76,
        "Rule": 0.74,
    }.get(knowledge_type, 0.7)


def _entry(sentence: str, domain: str, source_kind: str) -> Dict:
    knowledge_type = _knowledge_type(sentence)
    predicate = _predicate(sentence, knowledge_type, source_kind)
    return {
        "id": str(uuid.uuid4()),
        "predicate": predicate,
        "type": knowledge_type,
        "source": source_kind,
        "confidence": _confidence(knowledge_type),
        "context": domain,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "support_count": 1,
        "conflicts_with": [],
        "sentence": sentence.strip(),
    }


def extract_knowledge_entries(text: str, domain: str, source_kind: str) -> Dict:
    accepted: List[Dict] = []
    rejected: List[str] = []

    for sentence in _sentences(text):
        if _is_noise(sentence):
            rejected.append(sentence)
            continue
        accepted.append(_entry(sentence, domain, source_kind))

    return {
        "accepted_entries": accepted,
        "rejected_sentences": rejected,
        "stats": build_knowledge_stats(accepted, rejected),
    }


def build_knowledge_stats(accepted_entries: List[Dict], rejected_sentences: List[str]) -> Dict:
    return {
        "accepted": len(accepted_entries),
        "rejected": len(rejected_sentences),
        "knowledge_density": round(len(accepted_entries) / max(len(accepted_entries) + len(rejected_sentences), 1), 3),
        "type_distribution": dict(Counter(entry["type"] for entry in accepted_entries)),
    }


def normalize_llm_knowledge_entries(items: Any, domain: str, source_kind: str) -> List[Dict]:
    if not isinstance(items, list):
        return []

    normalized = []
    for item in items:
        if not isinstance(item, dict):
            continue

        sentence = str(item.get("sentence") or "").strip()
        predicate = str(item.get("predicate") or "").strip()
        knowledge_type = str(item.get("type") or "").strip().title()

        if not sentence or not predicate:
            continue

        if knowledge_type not in {"Fact", "Definition", "Claim", "Opinion", "Causal", "Rule"}:
            knowledge_type = _knowledge_type(sentence)

        confidence = item.get("confidence")
        try:
            confidence = float(confidence)
        except Exception:
            confidence = _confidence(knowledge_type)

        normalized.append({
            "id": str(uuid.uuid4()),
            "predicate": predicate,
            "type": knowledge_type,
            "source": source_kind,
            "confidence": round(min(max(confidence, 0.0), 1.0), 2),
            "context": domain,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "support_count": 1,
            "conflicts_with": [],
            "sentence": sentence,
        })

    return normalized


def _load_kb(kb_path: str) -> List[Dict]:
    if not os.path.exists(kb_path):
        return []
    with open(kb_path, "r", encoding="utf-8") as file:
        data = json.load(file)
    return data if isinstance(data, list) else []


def _save_kb(kb_path: str, entries: List[Dict]) -> None:
    os.makedirs(os.path.dirname(kb_path), exist_ok=True)
    with open(kb_path, "w", encoding="utf-8") as file:
        json.dump(entries, file, ensure_ascii=False, indent=2)


def _find_conflicts(existing_entries: List[Dict], new_entry: Dict) -> List[str]:
    conflicts = []
    predicate = new_entry["predicate"]
    target_context = new_entry.get("context")
    opposite_markers = [("reduces(", "causes("), ("improves(", "causes(")]

    for existing in existing_entries:
        if existing.get("context") != target_context:
            continue

        existing_predicate = existing.get("predicate", "")
        if predicate == existing_predicate:
            continue

        for positive, negative in opposite_markers:
            if predicate.startswith(positive) and existing_predicate.startswith(negative):
                conflicts.append(existing["id"])
            if predicate.startswith(negative) and existing_predicate.startswith(positive):
                conflicts.append(existing["id"])

    return conflicts


def merge_knowledge_entries(kb_path: str, new_entries: List[Dict]) -> Dict:
    existing_entries = _load_kb(kb_path)
    by_predicate = {entry["predicate"]: entry for entry in existing_entries}

    inserted = 0
    updated = 0

    for new_entry in new_entries:
        current = by_predicate.get(new_entry["predicate"])
        if current:
            current["support_count"] = int(current.get("support_count", 1)) + 1
            current["confidence"] = round(min(float(current.get("confidence", 0.7)) + 0.03, 0.99), 2)
            updated += 1
            continue

        conflicts = _find_conflicts(existing_entries, new_entry)
        new_entry["conflicts_with"] = conflicts
        existing_entries.append(new_entry)
        by_predicate[new_entry["predicate"]] = new_entry
        inserted += 1

        for conflict_id in conflicts:
            for entry in existing_entries:
                if entry["id"] == conflict_id and new_entry["id"] not in entry.get("conflicts_with", []):
                    entry.setdefault("conflicts_with", []).append(new_entry["id"])

    _save_kb(kb_path, existing_entries)

    return {
        "knowledge_base_size": len(existing_entries),
        "inserted": inserted,
        "updated": updated,
        "conflicts": sum(1 for entry in new_entries if entry.get("conflicts_with")),
        "entries": existing_entries,
    }


def knowledge_base_summary(kb_path: str) -> Dict:
    entries = _load_kb(kb_path)
    return {
        "total_entries": len(entries),
        "type_distribution": dict(Counter(entry.get("type", "Unknown") for entry in entries)),
        "domain_distribution": dict(Counter(entry.get("context", "unknown") for entry in entries)),
        "top_predicates": Counter(entry.get("predicate", "") for entry in entries).most_common(8),
        "entries": entries,
    }
