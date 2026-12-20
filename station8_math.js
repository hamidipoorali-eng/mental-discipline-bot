(function (root, factory) {
    const station8Math = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = station8Math;
    root.Station8Math = station8Math;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    const STORY_SCENARIOS = {
        purchase: {
            label: 'خرید',
            firstUnit: 'هزار تومان',
            secondUnit: 'عدد کالا',
            resultUnit: 'هزار تومان',
            prompt: (first, second) =>
                `قیمت هر کالا ${first} هزار تومان است. برای ${second} عدد کالا، هزینهٔ کل چند هزار تومان می‌شود؟`
        },
        bill: {
            label: 'بررسی صورت‌حساب',
            firstUnit: 'هزار تومان',
            secondUnit: 'نفر',
            resultUnit: 'هزار تومان',
            prompt: (first, second) =>
                `سهم هر نفر در صورت‌حساب ${first} هزار تومان است و ${second} نفر سهم یکسان دارند. جمع سهم‌ها چند هزار تومان است؟`
        },
        packages: {
            label: 'شمارش بسته‌ها',
            firstUnit: 'عدد',
            secondUnit: 'بسته',
            resultUnit: 'عدد',
            prompt: (first, second) =>
                `در هر بسته ${first} عدد وسیله است. در ${second} بسته، چند عدد وسیله وجود دارد؟`
        },
        measurement: {
            label: 'اندازه‌گیری',
            firstUnit: 'متر',
            secondUnit: 'متر',
            resultUnit: 'متر مربع',
            prompt: (first, second) =>
                `طول یک سطح ${first} متر و عرض آن ${second} متر است. مساحت سطح چند متر مربع است؟`
        }
    };

    function randomInt(random, min, max) {
        return Math.floor(random() * (max - min + 1)) + min;
    }

    function normalizeDigits(value) {
        return String(value)
            .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
            .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
            .trim();
    }

    function createResumeSnapshot(session, savedAt = new Date().toISOString()) {
        return {
            version: 1,
            station8Mode: session.station8Mode,
            station8Skill: session.station8Skill,
            station8Scenario: session.station8Scenario,
            qs: session.qs,
            qIndex: session.qIndex,
            station8StepIndex: session.station8StepIndex,
            station8Draft: session.station8Draft,
            savedAt
        };
    }

    function writeDatabase(storage, key, database) {
        try {
            storage.setItem(key, JSON.stringify(database));
            return { saved: true, error: null };
        } catch (error) {
            return { saved: false, error };
        }
    }

    function roundNearestTen(value) {
        return Math.floor((value + 5) / 10) * 10;
    }

    function factorBounds(value) {
        if (value % 10 === 0) return { lower: value, upper: value };
        return {
            lower: Math.floor(value / 10) * 10,
            upper: Math.ceil(value / 10) * 10
        };
    }

    function productBounds(first, second) {
        const firstBounds = factorBounds(first);
        const secondBounds = factorBounds(second);
        return {
            lower: firstBounds.lower * secondBounds.lower,
            upper: firstBounds.upper * secondBounds.upper
        };
    }

    function onesDigit(first, second) {
        return (first % 10 * (second % 10)) % 10;
    }

    function expectedDirection(first, second, roundedFirst, roundedSecond) {
        const firstChange = Math.sign(roundedFirst - first);
        const secondChange = Math.sign(roundedSecond - second);
        if (firstChange === 0 && secondChange === 0) return 'equal';
        if (firstChange * secondChange < 0) return 'unknown';
        return (firstChange || secondChange) > 0 ? 'lower' : 'higher';
    }

    function canRejectOption(value, bounds, digit) {
        return value < bounds.lower || value > bounds.upper || value % 10 !== digit;
    }

    function uniqueOptions(random, product, bounds, digit) {
        const candidates = [];
        const start = Math.max(0, bounds.lower - 500);
        const end = bounds.upper + 500;
        for (let value = start; value <= end; value++) {
            if (value !== product) candidates.push(value);
        }
        const shuffled = candidates
            .map(value => ({ value, sort: random() }))
            .sort((a, b) => a.sort - b.sort)
            .map(item => item.value);
        const selected = [product];
        const addCandidate = predicate => {
            const candidate = shuffled.find(value => !selected.includes(value) && predicate(value));
            if (candidate !== undefined) selected.push(candidate);
        };

        addCandidate(value => value >= bounds.lower && value <= bounds.upper && value % 10 !== digit);
        addCandidate(value => value >= bounds.lower && value <= bounds.upper && value % 10 === digit);
        addCandidate(value => (value < bounds.lower || value > bounds.upper) && value % 10 === digit);
        while (selected.length < 4) {
            addCandidate(() => true);
            if (selected.length < 4 && selected.length === candidates.length + 1) break;
        }
        const options = selected.map(value => ({
            value,
            rejectable: canRejectOption(value, bounds, digit)
        }));
        for (let index = options.length - 1; index > 0; index--) {
            const swapIndex = randomInt(random, 0, index);
            [options[index], options[swapIndex]] = [options[swapIndex], options[index]];
        }
        return options;
    }

    function randomFactor(random) {
        if (random() < 0.18) return randomInt(random, 2, 9) * 10;
        return randomInt(random, 11, 99);
    }

    function createQuestion(random = Math.random, kind = 'numeric', scenarioKey = null) {
        const first = randomFactor(random);
        const second = randomFactor(random);
        const roundedFirst = roundNearestTen(first);
        const roundedSecond = roundNearestTen(second);
        const product = first * second;
        const bounds = productBounds(first, second);
        const digit = onesDigit(first, second);
        const scenarios = Object.keys(STORY_SCENARIOS);
        const selectedScenario = scenarioKey && STORY_SCENARIOS[scenarioKey]
            ? scenarioKey
            : scenarios[randomInt(random, 0, scenarios.length - 1)];
        const scenario = kind === 'story' ? STORY_SCENARIOS[selectedScenario] : null;
        const crosswise = createCrosswiseWork(first, second);

        return {
            kind,
            scenario: scenario ? selectedScenario : null,
            scenarioLabel: scenario ? scenario.label : null,
            first,
            second,
            firstUnit: scenario ? scenario.firstUnit : null,
            secondUnit: scenario ? scenario.secondUnit : null,
            resultUnit: scenario ? scenario.resultUnit : null,
            prompt: scenario ? scenario.prompt(first, second) : `${first} × ${second}`,
            product,
            roundedFirst,
            roundedSecond,
            estimate: roundedFirst * roundedSecond,
            direction: expectedDirection(first, second, roundedFirst, roundedSecond),
            bounds,
            ones: digit,
            options: uniqueOptions(random, product, bounds, digit),
            crosswise
        };
    }

    function createCrosswiseWork(first, second) {
        const firstTens = Math.floor(first / 10);
        const firstOnes = first % 10;
        const secondTens = Math.floor(second / 10);
        const secondOnes = second % 10;
        const rightProduct = firstOnes * secondOnes;
        const middleCrossProduct = firstTens * secondOnes + firstOnes * secondTens;
        const middleTotal = middleCrossProduct + Math.floor(rightProduct / 10);
        const leftProduct = firstTens * secondTens;
        const leftTotal = leftProduct + Math.floor(middleTotal / 10);
        return {
            rightProduct,
            middleCrossProduct,
            middleTotal,
            leftProduct,
            leftTotal,
            product: first * second,
            carries: {
                right: Math.floor(rightProduct / 10),
                middle: Math.floor(middleTotal / 10)
            }
        };
    }

    function createQuestionSet(mode = 'combined', scenarioKey = 'all', random = Math.random) {
        let questions;
        if (mode === 'combined') {
            questions = [
                ...Array.from({ length: 5 }, () => createQuestion(random, 'numeric')),
                ...Array.from({ length: 5 }, () => createQuestion(random, 'story'))
            ];
        } else if (mode === 'realworld') {
            const scenarios = scenarioKey === 'all'
                ? Object.keys(STORY_SCENARIOS)
                : [STORY_SCENARIOS[scenarioKey] ? scenarioKey : 'purchase'];
            questions = Array.from({ length: 10 }, (_, index) =>
                createQuestion(random, 'story', scenarios[index % scenarios.length])
            );
        } else {
            questions = Array.from({ length: 10 }, () => createQuestion(random, 'numeric'));
        }

        for (let index = questions.length - 1; index > 0; index--) {
            const swapIndex = randomInt(random, 0, index);
            [questions[index], questions[swapIndex]] = [questions[swapIndex], questions[index]];
        }
        return questions;
    }

    function isStepCorrect(step) {
        if (step.type === 'multiple') {
            if (!Array.isArray(step.entered)) return false;
            const entered = step.entered.slice().sort((a, b) => a - b);
            const expected = step.expected.slice().sort((a, b) => a - b);
            return entered.length === expected.length && entered.every((value, index) => value === expected[index]);
        }
        if (step.type === 'number') return Number.isSafeInteger(step.entered) && step.entered === step.expected;
        return step.entered === step.expected;
    }

    function scoreQuestions(questions) {
        const scoreFor = skill => questions.filter(question => {
            const steps = question.steps.filter(step => step.skill === skill);
            return steps.length > 0 && steps.every(isStepCorrect);
        }).length;
        return {
            correct: questions.filter(question => question.correct === true).length,
            rounding: scoreFor('rounding'),
            estimate: scoreFor('estimate'),
            direction: scoreFor('direction'),
            bounds: scoreFor('bounds'),
            ones: scoreFor('ones'),
            elimination: scoreFor('elimination'),
            exact: scoreFor('crosswise')
        };
    }

    return {
        STORY_SCENARIOS,
        normalizeDigits,
        createResumeSnapshot,
        writeDatabase,
        roundNearestTen,
        factorBounds,
        productBounds,
        onesDigit,
        expectedDirection,
        canRejectOption,
        uniqueOptions,
        createQuestion,
        createCrosswiseWork,
        createQuestionSet,
        isStepCorrect,
        scoreQuestions
    };
});
