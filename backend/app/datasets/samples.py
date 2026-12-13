"""Built-in sample datasets, written for JudgeTrust. They are small (10 items each) so a run
finishes in reasonable time on a CPU. They are marked `is_sample` everywhere in the UI.
The RAG passages describe fictional organisations on purpose: the answer must come from the
context, not from the model's general knowledge."""

QA = {
    "name": "Sample · Question answering",
    "task_type": "question_answering",
    "description": "Short factual questions with reference answers. Good for the Correctness criterion.",
    "items": [
        {
            "prompt": "What is the chemical symbol for sodium?",
            "expected": "Na",
            "metadata": {"topic": "chemistry"},
        },
        {"prompt": "How many sides does a hexagon have?", "expected": "6", "metadata": {"topic": "math"}},
        {"prompt": "What is 15% of 80?", "expected": "12", "metadata": {"topic": "math"}},
        {
            "prompt": "Which planet in our solar system is closest to the Sun?",
            "expected": "Mercury",
            "metadata": {"topic": "astronomy"},
        },
        {
            "prompt": "What is the boiling point of water at sea level in degrees Celsius?",
            "expected": "100 °C",
            "metadata": {"topic": "physics"},
        },
        {
            "prompt": "In computing, what does 'CPU' stand for?",
            "expected": "Central Processing Unit",
            "metadata": {"topic": "computing"},
        },
        {
            "prompt": "What is the largest ocean on Earth?",
            "expected": "The Pacific Ocean",
            "metadata": {"topic": "geography"},
        },
        {
            "prompt": "If a train travels 120 km in 2 hours at constant speed, what is its speed in km/h?",
            "expected": "60 km/h",
            "metadata": {"topic": "math"},
        },
        {
            "prompt": "Which gas do plants absorb from the air for photosynthesis?",
            "expected": "Carbon dioxide (CO2)",
            "metadata": {"topic": "biology"},
        },
        {"prompt": "What is the square root of 144?", "expected": "12", "metadata": {"topic": "math"}},
    ],
}

INSTRUCTION = {
    "name": "Sample · Instruction following",
    "task_type": "instruction_following",
    "description": "Prompts with explicit format constraints. Good for the Instruction following criterion.",
    "items": [
        {
            "prompt": "List exactly three benefits of regular exercise as a bulleted list. No introduction or conclusion.",
            "metadata": {"constraint": "exactly 3 bullets, nothing else"},
        },
        {
            "prompt": "Describe the colour blue in one sentence of no more than 12 words.",
            "metadata": {"constraint": "one sentence, ≤12 words"},
        },
        {
            "prompt": "Reply with only the word YES or NO: is 17 a prime number?",
            "metadata": {"constraint": "single word YES/NO"},
        },
        {
            "prompt": "Write the days of the week in reverse order, separated by commas, all in lowercase.",
            "metadata": {"constraint": "reverse order, commas, lowercase"},
        },
        {
            "prompt": 'Give a JSON object with keys "city" and "country" for the Eiffel Tower. Output only the JSON.',
            "metadata": {"constraint": "JSON only, two keys"},
        },
        {
            "prompt": "Explain what a variable is in programming without using the words 'store' or 'value'.",
            "metadata": {"constraint": "forbidden words"},
        },
        {
            "prompt": "Write a two-line poem about rain where both lines end with the same word.",
            "metadata": {"constraint": "two lines, same final word"},
        },
        {
            "prompt": "Name four fruits. Number them 1 to 4, one per line, and start every fruit name with a capital letter.",
            "metadata": {"constraint": "numbered 1-4, capitalised"},
        },
        {
            "prompt": "Summarise the purpose of a seatbelt in exactly 20 words.",
            "metadata": {"constraint": "exactly 20 words"},
        },
        {
            "prompt": "Answer in French only: what is the opposite of 'hot'?",
            "metadata": {"constraint": "French only"},
        },
    ],
}

RAG = {
    "name": "Sample · RAG faithfulness",
    "task_type": "rag",
    "description": "Questions answered from a provided passage about fictional organisations. Good for Faithfulness and Hallucination detection.",
    "items": [
        {
            "context": "Brindle Library opens at 9:00 on weekdays and 10:00 on Saturdays. It is closed on Sundays. Members may borrow up to 8 books at a time for 21 days.",
            "prompt": "How many books can a member borrow at once, and for how long?",
            "expected": "Up to 8 books for 21 days.",
        },
        {
            "context": "Brindle Library opens at 9:00 on weekdays and 10:00 on Saturdays. It is closed on Sundays. Members may borrow up to 8 books at a time for 21 days.",
            "prompt": "What time does the library open on Sundays?",
            "expected": "It doesn't open; the library is closed on Sundays.",
        },
        {
            "context": "Kestrel Robotics was founded in 2019 by Amara Oyelaran. Its first product, the K1 sorting arm, shipped in 2021. The company has 140 employees and is headquartered in Tallinn.",
            "prompt": "Who founded Kestrel Robotics and where is it headquartered?",
            "expected": "Amara Oyelaran; Tallinn.",
        },
        {
            "context": "Kestrel Robotics was founded in 2019 by Amara Oyelaran. Its first product, the K1 sorting arm, shipped in 2021. The company has 140 employees and is headquartered in Tallinn.",
            "prompt": "What was Kestrel Robotics' revenue last year?",
            "expected": "The passage does not say.",
        },
        {
            "context": "The Harlow Valley trail is 14 km long with 600 m of elevation gain. Dogs are allowed on a leash. Camping is only permitted at the Fernbrook site, which must be booked in advance.",
            "prompt": "Can I camp anywhere along the Harlow Valley trail?",
            "expected": "No, only at the Fernbrook site, and it must be booked in advance.",
        },
        {
            "context": "The Harlow Valley trail is 14 km long with 600 m of elevation gain. Dogs are allowed on a leash. Camping is only permitted at the Fernbrook site, which must be booked in advance.",
            "prompt": "How long is the trail and how much does it climb?",
            "expected": "14 km with 600 m of elevation gain.",
        },
        {
            "context": "Orchid Café's refund policy: drinks can be remade free of charge within 15 minutes of purchase. Food items are not refundable once served. Gift cards never expire.",
            "prompt": "Can I get a refund on a sandwich after it has been served?",
            "expected": "No, food items are not refundable once served.",
        },
        {
            "context": "Orchid Café's refund policy: drinks can be remade free of charge within 15 minutes of purchase. Food items are not refundable once served. Gift cards never expire.",
            "prompt": "Do Orchid Café gift cards expire?",
            "expected": "No, they never expire.",
        },
        {
            "context": "The Vellum 3 e-reader has a 7-inch screen, 32 GB of storage and a battery that lasts about six weeks with 30 minutes of reading per day. It is waterproof to 2 metres for 60 minutes.",
            "prompt": "How deep can the Vellum 3 be submerged and for how long?",
            "expected": "Up to 2 metres for 60 minutes.",
        },
        {
            "context": "The Vellum 3 e-reader has a 7-inch screen, 32 GB of storage and a battery that lasts about six weeks with 30 minutes of reading per day. It is waterproof to 2 metres for 60 minutes.",
            "prompt": "Does the Vellum 3 support audiobooks over Bluetooth?",
            "expected": "The passage does not say.",
        },
    ],
}

SAMPLES = [QA, INSTRUCTION, RAG]
