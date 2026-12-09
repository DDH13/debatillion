import pytest

from debatillion.services.scoring import (
    BEST_SPEAKER,
    COMMON_GROUND,
    DEEP_CUT,
    FAIR_POINT,
    RARE_REBUTTAL,
    STRONG_CASE,
    TIERS,
    score_answer,
    tier_for,
)


@pytest.mark.parametrize(
    ("percentile", "tier"),
    [
        (0.0, COMMON_GROUND),
        (0.3999, COMMON_GROUND),
        (0.40, FAIR_POINT),
        (0.5999, FAIR_POINT),
        (0.60, STRONG_CASE),
        (0.7999, STRONG_CASE),
        (0.80, RARE_REBUTTAL),
        (0.9199, RARE_REBUTTAL),
        (0.92, DEEP_CUT),
        (0.9799, DEEP_CUT),
        (0.98, BEST_SPEAKER),
        (1.0, BEST_SPEAKER),
    ],
)
def test_tier_boundaries(percentile, tier):
    assert tier_for(percentile) is tier


def test_tier_points_and_order():
    assert [t.points for t in TIERS] == [10, 15, 30, 60, 85, 100]
    assert [t.label for t in TIERS] == [
        "Common Ground",
        "Fair Point",
        "Strong Case",
        "Rare Rebuttal",
        "Deep Cut",
        "Best Speaker",
    ]
    assert len({t.square for t in TIERS}) == 6


DIST = {1: 100, 2: 50, 3: 30, 4: 15, 5: 4, 6: 1}  # sums to 200


@pytest.mark.parametrize(
    ("answer_id", "tier", "percentile"),
    [
        (1, COMMON_GROUND, 0.0),
        (2, FAIR_POINT, 0.5),
        (3, STRONG_CASE, 0.75),
        (4, RARE_REBUTTAL, 0.9),
        (5, DEEP_CUT, 0.975),
        (6, BEST_SPEAKER, 0.995),
    ],
)
def test_score_answer_by_rarity(answer_id, tier, percentile):
    score = score_answer(DIST, answer_id, total=200, min_sample=30)
    assert score.tier is tier
    assert score.percentile == pytest.approx(percentile)
    assert score.points == tier.points
    assert not score.provisional


def test_ties_share_a_tier():
    dist = {1: 10, 2: 10, 3: 1}
    assert score_answer(dist, 1, 21, 0).tier is score_answer(dist, 2, 21, 0).tier is COMMON_GROUND
    assert score_answer(dist, 3, 21, 0).percentile == pytest.approx(20 / 21)


def test_below_min_sample_is_provisional_and_capped_at_deep_cut():
    score = score_answer(DIST, 6, total=29, min_sample=30)
    assert score.provisional
    assert score.tier is DEEP_CUT


def test_priors_give_a_fair_start():
    # First real answer to a rare choice: priors make it rare rather than "everyone's answer".
    dist = {1: 20, 2: 10, 3: 0 + 1}
    assert score_answer(dist, 3, total=1, min_sample=30).tier is DEEP_CUT


def test_empty_distribution():
    assert score_answer({}, 1, 0, 30).tier is COMMON_GROUND
