import os

_model = None


def _get_model():
    global _model
    if _model is not None:
        return _model

    try:
        from faster_whisper import WhisperModel
    except ImportError as exc:
        raise RuntimeError("faster-whisper is not installed") from exc

    model_name = os.getenv("WHISPER_MODEL", "tiny")
    _model = WhisperModel(model_name, device="cpu", compute_type="int8")
    return _model


def transcribe_video(path: str) -> str:
    model = _get_model()
    segments, _ = model.transcribe(path)
    return " ".join(seg.text.strip() for seg in segments if seg.text).strip()
