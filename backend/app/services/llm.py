"""Provider abstraction for OpenAI / Gemini, with a clearly-labelled mock mode."""
from __future__ import annotations

import logging
import time
from typing import TypeVar

from pydantic import BaseModel

from .. import mock
from ..config import settings

log = logging.getLogger("devteam.llm")
T = TypeVar("T", bound=BaseModel)


class LLMError(RuntimeError):
    pass


class LLM:
    def __init__(self) -> None:
        self.provider = settings.provider
        self.simulated = self.provider == "mock"
        self._chat = None

    def _model(self):
        if self._chat is None:
            if self.provider == "openai":
                from langchain_openai import ChatOpenAI

                kwargs = {}
                if settings.openai_base_url:
                    kwargs["base_url"] = settings.openai_base_url
                self._chat = ChatOpenAI(
                    model=settings.model or "gpt-4o",
                    temperature=settings.temperature,
                    timeout=120,
                    max_retries=2,
                    **kwargs,
                )
            elif self.provider == "gemini":
                from langchain_google_genai import ChatGoogleGenerativeAI

                self._chat = ChatGoogleGenerativeAI(
                    model=settings.model or "gemini-2.5-pro",
                    temperature=settings.temperature,
                    timeout=120,
                )
            else:
                raise LLMError(
                    f"Unknown AI_MODEL_PROVIDER '{self.provider}'. Use openai, gemini or mock."
                )
        return self._chat

    def structured(
        self,
        schema: type[T],
        system: str,
        user: str,
        role: str = "",
        retries: int = 2,
    ) -> T:
        if self.simulated:
            return mock.respond(schema, role, user)
        last_error: Exception | None = None
        for attempt in range(retries + 1):
            try:
                result = self._model().with_structured_output(schema).invoke(
                    [("system", system), ("human", user)]
                )
                if isinstance(result, schema):
                    return result
                return schema.model_validate(result)
            except Exception as exc:  # noqa: BLE001 - retried and then surfaced
                last_error = exc
                log.warning("LLM %s attempt %s failed: %s", schema.__name__, attempt + 1, exc)
                if attempt < retries:
                    time.sleep(1.5 * (attempt + 1))
        raise LLMError(f"Model failed to produce valid {schema.__name__}: {last_error}")

    def describe(self) -> dict:
        return {
            "provider": self.provider,
            "model": settings.model or ("template" if self.simulated else "provider default"),
            "simulated": self.simulated,
        }


llm = LLM()
