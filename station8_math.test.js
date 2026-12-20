const test = require('node:test');
const assert = require('node:assert/strict');
const math = require('./station8_math.js');

function deterministicRandom(seed = 123456) {
    let state = seed;
    return () => {
        state = (state * 48271) % 2147483647;
        return state / 2147483647;
    };
}

test('rounding uses half-up and exact tens have identical bounds', () => {
    assert.equal(math.normalizeDigits('۱۲۳'), '123');
    assert.equal(math.normalizeDigits('١٢٣'), '123');
    assert.equal(math.normalizeDigits('123'), '123');
    assert.equal(math.roundNearestTen(24), 20);
    assert.equal(math.roundNearestTen(25), 30);
    assert.deepEqual(math.factorBounds(40), { lower: 40, upper: 40 });
    assert.deepEqual(math.factorBounds(45), { lower: 40, upper: 50 });
});

test('product bounds and mixed rounding direction follow the required rules', () => {
    assert.deepEqual(math.productBounds(42, 67), { lower: 2400, upper: 3500 });
    assert.deepEqual(math.productBounds(40, 20), { lower: 800, upper: 800 });
    assert.equal(math.expectedDirection(12, 25, 10, 30), 'unknown');
    assert.equal(math.expectedDirection(42, 67, 40, 60), 'higher');
    assert.equal(math.expectedDirection(40, 20, 40, 20), 'equal');
});

test('generated options are unique and only rejectable by bounds or ones digit', () => {
    const question = math.createQuestion(deterministicRandom());
    const values = question.options.map(option => option.value);
    assert.equal(new Set(values).size, values.length);
    assert.ok(question.options.some(option => !option.rejectable));
    for (const option of question.options) {
        assert.equal(
            option.rejectable,
            math.canRejectOption(option.value, question.bounds, question.ones)
        );
    }
    assert.equal(question.options.find(option => option.value === question.product).rejectable, false);
});

test('correct answer position is shuffled across generated rejection exercises', () => {
    const positions = new Set();
    for (let seed = 1; seed <= 150; seed++) {
        const question = math.createQuestion(deterministicRandom(seed));
        positions.add(question.options.findIndex(option => option.value === question.product));
    }
    assert.ok(positions.size > 1);
});

test('options are rejected only when outside the inclusive bounds or wrong in the ones digit', () => {
    const bounds = { lower: 120, upper: 180 };
    assert.equal(math.canRejectOption(120, bounds, 0), false);
    assert.equal(math.canRejectOption(180, bounds, 0), false);
    assert.equal(math.canRejectOption(130, bounds, 0), false);
    assert.equal(math.canRejectOption(131, bounds, 0), true);
    assert.equal(math.canRejectOption(119, bounds, 9), true);
    assert.equal(math.canRejectOption(181, bounds, 1), true);
});

test('crosswise work includes carries and reconstructs the exact product', () => {
    const work = math.createCrosswiseWork(78, 96);
    assert.equal(work.rightProduct, 48);
    assert.equal(work.carries.right, 4);
    assert.equal(work.middleTotal, 118);
    assert.equal(work.carries.middle, 11);
    assert.equal(work.leftTotal, 74);
    assert.equal(work.product, 7488);
});

test('session generators produce the required 5 numeric and 5 contextual questions', () => {
    const combined = math.createQuestionSet('combined', 'all', deterministicRandom());
    assert.equal(combined.length, 10);
    assert.equal(combined.filter(question => question.kind === 'numeric').length, 5);
    assert.equal(combined.filter(question => question.kind === 'story').length, 5);

    const stories = math.createQuestionSet('realworld', 'all', deterministicRandom(987));
    assert.equal(stories.length, 10);
    assert.ok(stories.every(question => question.kind === 'story' && question.resultUnit));

    const purchase = math.createQuestion(deterministicRandom(4321), 'story', 'purchase');
    const bill = math.createQuestion(deterministicRandom(5678), 'story', 'bill');
    for (const question of [purchase, bill]) {
        assert.equal(question.firstUnit, 'هزار تومان');
        assert.equal(question.resultUnit, 'هزار تومان');
        assert.match(question.prompt, /هزار تومان/);
    }
});

test('generated questions preserve bounds, estimates, ones digits, and crosswise products', () => {
    for (let seed = 1; seed <= 100; seed++) {
        const question = math.createQuestion(deterministicRandom(seed));
        assert.ok(question.bounds.lower <= question.product);
        assert.ok(question.product <= question.bounds.upper);
        assert.equal(question.estimate, question.roundedFirst * question.roundedSecond);
        assert.equal(question.ones, question.product % 10);
        assert.equal(question.crosswise.product, question.product);
        assert.equal(new Set(question.options.map(option => option.value)).size, question.options.length);
    }
});

test('resume snapshots and database writes preserve progress and existing station data', () => {
    const session = {
        station8Mode: 'combined',
        station8Skill: null,
        station8Scenario: 'all',
        qs: [{ steps: [{ entered: 20 }] }],
        qIndex: 2,
        station8StepIndex: 3,
        station8Draft: '۴۰'
    };
    const snapshot = math.createResumeSnapshot(session, '2026-12-19T00:00:00.000Z');
    assert.equal(snapshot.qIndex, 2);
    assert.equal(snapshot.station8StepIndex, 3);
    assert.equal(snapshot.station8Draft, '۴۰');

    const database = {
        multiplication: { station7History: [{ id: 'existing' }], station8Resume: snapshot },
        lang: { eps: { 1: 4 } }
    };
    let writtenKey;
    let writtenValue;
    const result = math.writeDatabase({
        setItem(key, value) { writtenKey = key; writtenValue = value; }
    }, 'discipline_db_v13', database);
    assert.equal(result.saved, true);
    assert.equal(writtenKey, 'discipline_db_v13');
    assert.deepEqual(JSON.parse(writtenValue), database);
    assert.equal(math.writeDatabase({ setItem() { throw new Error('quota'); } }, 'db', database).saved, false);
});

test('skill scores are calculated independently across ten questions and all rejection choices', () => {
    const questions = Array.from({ length: 10 }, (_, index) => ({
        correct: true,
        steps: [
            { skill: 'rounding', type: 'number', expected: 20, entered: 20 },
            { skill: 'estimate', type: 'number', expected: 600, entered: index === 1 ? 601 : 600 },
            { skill: 'bounds', type: 'number', expected: 400, entered: 400 },
            { skill: 'elimination', type: 'multiple', expected: [1, 3], entered: index === 2 ? [1] : [3, 1] },
            { skill: 'crosswise', type: 'number', expected: 4, entered: 4 }
        ]
    }));
    questions[0].steps[0].entered = 30;
    questions[3].steps[4].entered = 5;
    const scores = math.scoreQuestions(questions);
    assert.equal(scores.rounding, 9);
    assert.equal(scores.estimate, 9);
    assert.equal(scores.bounds, 10);
    assert.equal(scores.elimination, 9);
    assert.equal(scores.exact, 9);
    assert.equal(scores.correct, 10);
});
