/* =========================================================
   ELIANA'S NAIL STUDIO
   BOOKING SYSTEM + SUPABASE AVAILABILITY
========================================================= */

/* 1. SUPABASE CONNECTION */

const SUPABASE_URL =
    "https://kyonstvpolakjhrecqcj.supabase.co";

const SUPABASE_ANON_KEY =
    "sb_publishable_nsqFsxiE1238R9D4QZqiQA_bJfMioyd";

const supabaseClient = window.supabase
    ? window.supabase.createClient(
        SUPABASE_URL,
        SUPABASE_ANON_KEY
    )
    : null;


/* 2. BUSINESS SETTINGS */

// Appointment start times: 9 AM–8 PM.

const allTimes = [];

for (
    let minutes = 9 * 60;
    minutes <= 20 * 60;
    minutes += 30
) {
    allTimes.push(minutesToTime(minutes));
}

// Latest permitted appointment end time.

const CLOSING_MINUTES = timeToMinutes("8:30 PM");

// Weekly schedule begins November 16, 2026.

const WEEKLY_BLOCKING_START_DATE = "2026-11-16";

// Sunday = 0, Monday = 1, Tuesday = 2,
// Wednesday = 3, Thursday = 4, Friday = 5,
// Saturday = 6.

const PERMANENTLY_BLOCKED_WEEKDAYS = [
    0, 1, 2, 5
];

// Weekly unavailable hours.

const WEEKLY_BLOCKED_HOURS = {
    3: {
        start: "10:00 AM",
        end: "7:00 PM"
    },

    4: {
        start: "9:30 AM",
        end: "11:59 PM"
    }
};

// Service durations.

const serviceDurations = {
    "Manicure": 1.5,
    "Pedicure": 2.0,
    "Gel": 1.5,
    "Acrylic": 2.5,
    "Basic": 0.5,
    "Minimal Design": 1,
    "Max Design": 2.5
};


/* 3. BOOKING STATE */

let selectedDate = "";
let selectedTime = "";

let selectedAdditionalServices = [];

let availabilityBlocks = [];
let databaseBlockedWeekdays = [];

let datePicker = null;

let availabilityRequestNumber = 0;

const timeSlotsContainer =
    document.getElementById("timeSlots");


/* 4. TIME AND DATE HELPERS */

function timeToMinutes(time) {

    if (!time) return 0;

    const value = String(time).trim();

    // Supabase TIME format: 09:00 or 09:00:00.

    const sqlMatch = value.match(
        /^(\d{1,2}):(\d{2})(?::\d{2})?$/
    );

    if (sqlMatch) {
        return (
            Number(sqlMatch[1]) * 60 +
            Number(sqlMatch[2])
        );
    }

    // Display format: 9:00 AM.

    const displayMatch = value.match(
        /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i
    );

    if (!displayMatch) return 0;

    let hour = Number(displayMatch[1]);

    const minute = Number(displayMatch[2]);

    const ampm = displayMatch[3].toUpperCase();

    if (ampm === "PM" && hour !== 12) {
        hour += 12;
    }

    if (ampm === "AM" && hour === 12) {
        hour = 0;
    }

    return hour * 60 + minute;
}


function minutesToTime(totalMinutes) {

    const hour = Math.floor(totalMinutes / 60);

    const minute = totalMinutes % 60;

    const ampm = hour >= 12 ? "PM" : "AM";

    let displayHour = hour % 12;

    if (displayHour === 0) {
        displayHour = 12;
    }

    return `${displayHour}:${String(minute).padStart(2, "0")} ${ampm}`;
}


function getTodayString() {

    const today = new Date();

    return [
        today.getFullYear(),
        String(today.getMonth() + 1).padStart(2, "0"),
        String(today.getDate()).padStart(2, "0")
    ].join("-");
}


function dateStringToLocalDate(dateString) {

    const [year, month, day] =
        dateString.split("-").map(Number);

    return new Date(year, month - 1, day);
}


function getDateFromPickerDate(date) {

    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("-");
}


function isPastTime(date, time) {

    if (!date || !time) return false;

    const today = getTodayString();

    if (date < today) return true;

    if (date > today) return false;

    const now = new Date();

    const currentMinutes =
        now.getHours() * 60 + now.getMinutes();

    return timeToMinutes(time) <= currentMinutes;
}


function rangesOverlap(
    startA,
    endA,
    startB,
    endB
) {
    return startA < endB && endA > startB;
}
