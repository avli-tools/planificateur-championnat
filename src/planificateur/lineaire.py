"""Linear expressions over the model's columns, independent of any solver (ADR 002).

A column is an integer index given by the backend. Keeping expressions here, instead
of using each solver's own type, lets the model be written once, lets HiGHS build its
rows in bulk, and makes "is this expression constant?" a question for the model.
"""

from collections.abc import Iterable

Number = int | float


class Lin:
    """``Σ coef · column + const``."""

    __slots__ = ("const", "terms")

    def __init__(self, terms: dict[int, Number] | None = None, const: Number = 0):
        self.terms = terms if terms is not None else {}
        self.const = const

    @staticmethod
    def var(column: int) -> "Lin":
        return Lin({column: 1})

    def is_constant(self) -> bool:
        return not any(self.terms.values())

    def _merged(self, other: "Lin | Number", sign: int) -> "Lin":
        if isinstance(other, Lin):
            terms = dict(self.terms)
            for column, coef in other.terms.items():
                terms[column] = terms.get(column, 0) + sign * coef
            return Lin(terms, self.const + sign * other.const)
        return Lin(dict(self.terms), self.const + sign * other)

    def __add__(self, other: "Lin | Number") -> "Lin":
        return self._merged(other, 1)

    __radd__ = __add__

    def __sub__(self, other: "Lin | Number") -> "Lin":
        return self._merged(other, -1)

    def __rsub__(self, other: Number) -> "Lin":
        return (-self) + other

    def __mul__(self, factor: Number) -> "Lin":
        return Lin({c: v * factor for c, v in self.terms.items()}, self.const * factor)

    __rmul__ = __mul__

    def __neg__(self) -> "Lin":
        return self * -1

    def __repr__(self) -> str:
        return f"Lin({self.terms}, {self.const})"


def total(items: Iterable["Lin | Number"]) -> Lin:
    """Sum of many expressions, in one dictionary (``sum`` would copy at each step)."""
    terms: dict[int, Number] = {}
    const: Number = 0
    for item in items:
        if isinstance(item, Lin):
            for column, coef in item.terms.items():
                terms[column] = terms.get(column, 0) + coef
            const += item.const
        else:
            const += item
    return Lin(terms, const)


def weighted(pairs: Iterable[tuple[Number, "Lin"]]) -> Lin:
    """``Σ weight · expression``."""
    return total(expr * weight for weight, expr in pairs)
