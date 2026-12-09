class GameError(Exception):
    """A domain error the API turns into a JSON error response."""

    def __init__(self, status: int, code: str, message: str, **extra: object) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.extra = extra


def not_found(what: str) -> GameError:
    return GameError(404, "not_found", f"{what} not found")
