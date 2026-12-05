import enum
from sqlalchemy import DateTime, Enum, func
from sqlalchemy.orm import DeclarativeBase, mapped_column


class Base(DeclarativeBase):
    pass


def pg_enum(enum_cls: type[enum.Enum], name: str) -> Enum:
    return Enum(enum_cls, name=name, values_callable=lambda e: [m.value for m in e])


def created_at_column():
    return mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

