/* =========================================================
   ELIANA'S NAIL STUDIO
   COMPLETE BOOKING SYSTEM + SUPABASE AVAILABILITY
========================================================= */


/* =========================================================
   1. SUPABASE CONNECTION
========================================================= */

const SUPABASE_URL =
    "https://kyonstvpolakjhrecqcj.supabase.co";

// Keep your existing Supabase publishable/anon key here.
const SUPABASE_ANON_KEY =
    "sb_publishable_nsqFsxiE1238R9D4QZqiQA_bJfMioyd";

const supabaseClient = window.supabase
    ? window.supabase.createClient(
        SUPABASE_URL,
        SUPABASE_ANON_KEY
    )
    : null;


/* =========================================================
   2. BUSINESS SETTINGS
========================================================= */

// Weekly schedule begins November 16, 2026.
const WEEKLY_BLOCKING_START_DATE = "2026-11-16";

// Appointment starts are every 30 minutes.
// 9 AM through 8 PM.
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

// Sunday = 0
// Monday = 1
// Tuesday = 2
// Wednesday = 3
// Thursday = 4
// Friday = 5
// Saturday = 6

// These weekdays are unavailable starting
// WEEKLY_BLOCKING_START_DATE.
const PERMANENTLY_BLOCKED_WEEKDAYS = [
    0, 1, 2, 5
];

// Wednesday and Thursday:
// Only 9 AM appointment starts are allowed.
//
// Saturday:
// Appointment starts are allowed from 9 AM
// through 8 PM, subject to appointment duration.

const WEEKLY_BLOCKED_HOURS = {
    3: {
        start: "9:30 AM",
        end: "11:59 PM"
    },

    4: {
        start: "9:30 AM",
        end: "11:59 PM"
    }
};

// Only actual services determine appointment duration.
// Polish and design selections do not add time.
//
// Adjust these values if your actual service times differ.

const serviceDurations = {
    "Manicure": 1.5,
    "Pedicure": 2.0,
    "Gel": 1.5,
    "Acrylic": 2.5,
    "Basic": 0.5
};


/* =========================================================
   3. BOOKING STATE
========================================================= */

let selectedDate = "";
let selectedTime = "";

let selectedAdditionalServices = [];

let availabilityBlocks = [];
let databaseBlockedWeekdays = [];

let datePicker = null;

let availabilityRequestNumber = 0;

const timeSlotsContainer =
    document.getElementById("timeSlots");


/* =========================================================
   4. TIME AND DATE HELPERS
========================================================= */

function timeToMinutes(time) {
    if (time === null || time === undefined || time === "") return NaN;

    const value = String(time).trim();

    // Supabase TIME values: 09:00, 09:00:00
    const sqlMatch = value.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
    if (sqlMatch) {
        const hour = Number(sqlMatch[1]);
        const minute = Number(sqlMatch[2]);
        if (hour > 23 || minute > 59) return NaN;
        return hour * 60 + minute;
    }

    // Display values: 9:00 AM / 9:00PM
    const displayMatch = value.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!displayMatch) return NaN;

    let hour = Number(displayMatch[1]);
    const minute = Number(displayMatch[2]);
    const ampm = displayMatch[3].toUpperCase();
    if (hour < 1 || hour > 12 || minute > 59) return NaN;

    if (ampm === "PM" && hour !== 12) hour += 12;
    if (ampm === "AM" && hour === 12) hour = 0;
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


function isPastTime(dateString, time) {
    if (!dateString || !time) return false;

    const today = getTodayString();

    if (dateString < today) return true;
    if (dateString > today) return false;

    const now = new Date();

    const currentMinutes =
        now.getHours() * 60 + now.getMinutes();

    return timeToMinutes(time) <= currentMinutes;
}


function rangesOverlap(startA, endA, startB, endB) {
    return startA < endB && endA > startB;
}


/* =========================================================
   5. LOAD AVAILABILITY FROM SUPABASE
========================================================= */

async function loadAvailabilitySettings() {
    if (!supabaseClient) {
        throw new Error("Supabase is not connected.");
    }

    const [blocksResult, weekdaysResult] =
        await Promise.all([
            supabaseClient
                .from("availability_blocks")
                .select(
                    "id, blocked_date, start_time, end_time, all_day, reason"
                ),

            supabaseClient
                .from("blocked_weekdays")
                .select("weekday, reason")
        ]);

    if (blocksResult.error) {
        console.error(
            "availability_blocks error:",
            blocksResult.error
        );

        throw blocksResult.error;
    }

    if (weekdaysResult.error) {
        console.error(
            "blocked_weekdays error:",
            weekdaysResult.error
        );

        throw weekdaysResult.error;
    }

    availabilityBlocks = blocksResult.data || [];

    databaseBlockedWeekdays =
        (weekdaysResult.data || [])
            .map(row => Number(row.weekday))
            .filter(day =>
                Number.isInteger(day) &&
                day >= 0 &&
                day <= 6
            );
}


function getBlocksForDate(dateString) {
    return availabilityBlocks.filter(
        block => block.blocked_date === dateString
    );
}


/* =========================================================
   6. CHECK DATE AVAILABILITY
========================================================= */

function isDateBlocked(dateString) {
    if (!dateString) return false;

    const date = dateStringToLocalDate(dateString);
    const weekday = date.getDay();

    // Apply recurring weekday restrictions only
    // from the scheduled start date onward.
    if (dateString >= WEEKLY_BLOCKING_START_DATE) {

        if (
            PERMANENTLY_BLOCKED_WEEKDAYS.includes(weekday)
        ) {
            return true;
        }

        if (
            databaseBlockedWeekdays.includes(weekday)
        ) {
            return true;
        }
    }

    // Check individual all-day blocks.
    return getBlocksForDate(dateString).some(
        block => block.all_day === true
    );
}


/* =========================================================
   7. CHECK WEEKLY AND DATE-SPECIFIC TIME BLOCKS
========================================================= */

// This function checks a time range against:
//
// 1. Weekly unavailable hours
// 2. Individual Supabase time blocks
//
// Weekly restrictions are checked separately from
// the full appointment duration.

function isTimeRangeBlocked(
    dateString,
    startMinutes,
    endMinutes,
    ignoreWeeklyBlock = false
) {
    if (!dateString) return false;

    const date = dateStringToLocalDate(dateString);
    const weekday = date.getDay();

    // Weekly restrictions.
    if (
        dateString >= WEEKLY_BLOCKING_START_DATE &&
        !ignoreWeeklyBlock
    ) {
        const weeklyBlock =
            WEEKLY_BLOCKED_HOURS[weekday];

        if (weeklyBlock) {
            const weeklyStart =
                timeToMinutes(weeklyBlock.start);

            const weeklyEnd =
                timeToMinutes(weeklyBlock.end);

            if (
                rangesOverlap(
                    startMinutes,
                    endMinutes,
                    weeklyStart,
                    weeklyEnd
                )
            ) {
                return true;
            }
        }
    }

    // Individual Supabase blocks always apply.
    return getBlocksForDate(dateString).some(block => {
        if (block.all_day === true) {
            return true;
        }

        if (!block.start_time || !block.end_time) {
            return false;
        }

        const blockStart =
            timeToMinutes(block.start_time);

        const blockEnd =
            timeToMinutes(block.end_time);

        return rangesOverlap(
            startMinutes,
            endMinutes,
            blockStart,
            blockEnd
        );
    });
}


// Check the appointment's starting 30-minute slot.
//
// Wednesday and Thursday 9 AM are allowed.
// Weekly restrictions do not reject the appointment
// just because it continues into later unavailable hours.

function appointmentOverlapsBlockedTime(
    dateString,
    appointmentStartTime
) {
    if (!dateString || !appointmentStartTime) {
        return true;
    }

    const date = dateStringToLocalDate(dateString);
    const startMinutes =
