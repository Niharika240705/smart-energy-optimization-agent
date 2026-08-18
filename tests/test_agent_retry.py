from python.energy_opt.agent import _parse_retry_after
from python.energy_opt.config import groq_model_candidates


def test_model_candidates_use_supported_groq_fallback():
    candidates = groq_model_candidates()
    assert "llama-3.1-8b-instant" in candidates
    assert "llama3-8b-8192" not in "|".join(candidates)


def test_parse_retry_after_handles_seconds_header():
    assert _parse_retry_after({"retry-after": "7"}) == 7
    assert _parse_retry_after({"Retry-After": "12"}) == 12
