from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, StringConstraints, Field, model_validator

Identifier = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{1,100}$")]
Question = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)]


class Scope(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["all", "selected", "passage", "compare"] = "all"
    document_ids: list[Identifier] = Field(default_factory=list, max_length=40)
    passage_id: Identifier | None = None

    @model_validator(mode="after")
    def validate_scope(self):
        size = len(self.document_ids)
        if len(set(self.document_ids)) != size:
            raise ValueError("Source IDs must be different.")
        valid = {
            "all": size == 0 and self.passage_id is None,
            "selected": size > 0 and self.passage_id is None,
            "passage": size == 0 and self.passage_id is not None,
            "compare": size == 2 and self.passage_id is None,
        }
        if not valid[self.mode]:
            raise ValueError("The scope is incomplete.")
        return self


class Ask(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: Question
    request_id: Identifier
    scope: Scope = Field(default_factory=Scope)
    conversation_id: Identifier | None = None
