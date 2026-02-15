import httpx
import json
from urllib.parse import quote
from .models import *


class TRPCClient:
    def __init__(self, base_url: str = "http://localhost:3000/api/trpc"):
        self.base_url = base_url.rstrip("/")
        self.http = httpx.Client()

    def user_get_by_id(self, input: UserGetByIdInput) -> UserGetByIdOutput:
        url = f"{self.base_url}/user.getById"
        encoded = quote(json.dumps(input.model_dump(by_alias=True)))
        resp = self.http.get(url, params={"input": encoded})
        resp.raise_for_status()
        return UserGetByIdOutput(**resp.json()["result"]["data"])

    def user_create(self, input: UserCreateInput) -> UserCreateOutput:
        url = f"{self.base_url}/user.create"
        resp = self.http.post(url, json={"json": input.model_dump(by_alias=True)})
        resp.raise_for_status()
        return UserCreateOutput(**resp.json()["result"]["data"])

    def post_list(self, input: PostListInput) -> PostListOutput:
        url = f"{self.base_url}/post.list"
        encoded = quote(json.dumps(input.model_dump(by_alias=True)))
        resp = self.http.get(url, params={"input": encoded})
        resp.raise_for_status()
        return PostListOutput(**resp.json()["result"]["data"])
