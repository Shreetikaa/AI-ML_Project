import os
import re

try:
    from ..utils.chunking import chunk_text
except ImportError:
    from utils.chunking import chunk_text

_MODEL_NAME = "facebook/bart-large-cnn"
_tokenizer = None
_model = None
_torch = None


def _load_model():
    global _tokenizer, _model, _torch
    if _tokenizer is not None and _model is not None and _torch is not None:
        return _tokenizer, _model, _torch

    if os.getenv("USE_HF_SUMMARIZER", "").lower() not in {"1", "true", "yes"}:
        return None, None, None

    try:
        import torch
        from transformers import AutoTokenizer, AutoModelForSeq2SeqLM
    except ImportError:
        return None, None, None

    local_only = os.getenv("ALLOW_MODEL_DOWNLOADS", "").lower() not in {"1", "true", "yes"}
    device = torch.device("cpu")
    tokenizer = AutoTokenizer.from_pretrained(_MODEL_NAME, local_files_only=local_only)
    model = AutoModelForSeq2SeqLM.from_pretrained(_MODEL_NAME, local_files_only=local_only).to(device)
    model.eval()

    _tokenizer = tokenizer
    _model = model
    _torch = torch
    return _tokenizer, _model, _torch


def _simple_extractive_summary(text: str, max_sentences: int = 4) -> str:
    sentences = [
        sentence.strip()
        for sentence in re.split(r"(?<=[.!?])\s+", text)
        if len(sentence.strip()) > 30
    ]
    if not sentences:
        return text[:600].strip()
    return " ".join(sentences[:max_sentences]).strip()


def _summarize_chunk(chunk: str, max_length=150, min_length=50) -> str:
    tokenizer, model, torch = _load_model()
    if not tokenizer or not model or not torch:
        return _simple_extractive_summary(chunk)

    inputs = tokenizer(
        chunk,
        return_tensors="pt",
        truncation=True,
        max_length=1024
    ).to(model.device)

    with torch.no_grad():
        summary_ids = model.generate(
            **inputs,
            num_beams=4,
            max_length=max_length,
            min_length=min_length,
            early_stopping=True,
            forced_bos_token_id=0
        )

    return tokenizer.decode(summary_ids[0], skip_special_tokens=True)


def summarize_text(text: str) -> str:
    text = (text or "").strip()
    if len(text) < 50:
        return "Text too short to summarize."

    chunks = chunk_text(text, 1000)
    summaries = []
    for c in chunks:
        c = c.strip()
        if c:
            try:
                summaries.append(_summarize_chunk(c))
            except Exception:
                summaries.append(_simple_extractive_summary(c))

    return " ".join(summaries).strip()
