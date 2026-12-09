import pytest

from debatillion.services.admin_content import CsvImportError, parse_answer_csv


def test_parses_rows_with_optional_trivia_and_header():
    rows = parse_answer_csv("answer,score,trivia\nStraw man,10,Easy to knock down\nAd hominem,8\n")
    assert [(r.line, r.text, r.score, r.trivia) for r in rows] == [
        (2, "Straw man", 10, "Easy to knock down"),
        (3, "Ad hominem", 8, None),
    ]


def test_no_header_bom_crlf_quotes_and_blank_lines():
    source = '﻿Straw man,10\r\n\r\n"Hasty generalisation, or not",3,"Says ""too much"", too fast"\r\n'
    rows = parse_answer_csv(source.encode("utf-8"))
    assert [(r.line, r.text, r.score, r.trivia) for r in rows] == [
        (1, "Straw man", 10, None),
        (3, "Hasty generalisation, or not", 3, 'Says "too much", too fast'),
    ]


def test_blank_trivia_cell_is_none():
    assert parse_answer_csv("Red herring,5,  \n")[0].trivia is None


def test_collects_every_bad_line():
    source = "Straw man,ten\n,4\nRed herring,-1\nOne,1,two,three\nstraw  MAN,2\nStraw man,1\n"
    with pytest.raises(CsvImportError) as exc:
        parse_answer_csv(source)
    errors = [(e.line, e.message.split(" ")[0]) for e in exc.value.errors]
    assert errors == [(1, "score"), (2, "answer"), (3, "score"), (4, "expected"), (6, "'Straw")]


def test_empty_file_and_bad_encoding():
    with pytest.raises(CsvImportError, match="no answers"):
        parse_answer_csv("answer,score\n\n")
    with pytest.raises(CsvImportError, match="UTF-8"):
        parse_answer_csv(b"\xff\xfe\x00bad")
