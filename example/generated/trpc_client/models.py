from __future__ import annotations

from pydantic import BaseModel, Field
from typing import Any, Dict, List, Optional, Union


class UserGetByIdInput(BaseModel):
    id: str


class UserGetByIdOutput(BaseModel):
    id: str
    name: str
    email: Optional[str] = Field(None)


class UserCreateInput(BaseModel):
    name: str
    email: str


class UserCreateOutput(BaseModel):
    id: str
    name: str
    email: str


class PostListInput(BaseModel):
    limit: Optional[int] = Field(None)
    cursor: Optional[str] = Field(None)


class PostListOutputItems(BaseModel):
    id: str
    title: str
    content: str
    authorId: str


class PostListOutput(BaseModel):
    items: List[PostListOutputItems]
    nextCursor: Optional[str] = Field(None)
