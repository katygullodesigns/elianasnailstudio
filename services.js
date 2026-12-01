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

let supabaseClient = null;

function initializeSupabaseClient() {
    if (!supabaseClient && window.supabase && typeof window.supabase.createClient === "function") {
        supabaseClient = window.supabase.createClient(
            SUPABASE_URL,
            SUPABASE_ANON_KEY
        );
    }

    return supabaseClient;
}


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

let timeSlotsContainer = null;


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
        timeToMinutes(appointmentStartTime);

    const weekday = date.getDay();

    const isNineAM = startMinutes === 9 * 60;

    const isWednesdayOrThursday =
        weekday === 3 || weekday === 4;

    const allowNineAM =
        dateString >= WEEKLY_BLOCKING_START_DATE &&
        isNineAM &&
        isWednesdayOrThursday;

    // Only check the starting 30-minute slot
    // against weekly restrictions.
    //
    // Date-specific blocks are checked separately
    // against the full appointment duration.

    return isTimeRangeBlocked(
        dateString,
        startMinutes,
        startMinutes + 30,
        allowNineAM
    );
}


// Check the full appointment against individual
// date-specific blocks, but not recurring weekly hours.

function appointmentOverlapsDateSpecificBlock(
    dateString,
    startMinutes,
    endMinutes
) {
    return getBlocksForDate(dateString).some(block => {
        if (block.all_day === true) {
            return true;
        }

        if (!block.start_time || !block.end_time) {
            return false;
        }

        return rangesOverlap(
            startMinutes,
            endMinutes,
            timeToMinutes(block.start_time),
            timeToMinutes(block.end_time)
        );
    });
}


/* =========================================================
   8. LOAD EXISTING APPOINTMENTS
========================================================= */

async function getBookedAppointments() {
    if (!supabaseClient) {
        throw new Error("Supabase is not connected.");
    }

    const { data, error } = await supabaseClient
        .from("appointments")
        .select("date, time, duration, blocked_times, status");

    if (error) {
        console.error("Could not load appointments:", error);
        throw error;
    }

    const bookedByDate = {};

    (data || []).forEach(appointment => {
        if (!appointment.date) return;

        const status = String(appointment.status || "").toLowerCase();

        // Ignore appointments that should not reserve time.
        if (["cancelled", "canceled", "deleted", "declined", "rejected"].includes(status)) {
            return;
        }

        if (!bookedByDate[appointment.date]) {
            bookedByDate[appointment.date] = [];
        }

        const bookedTimes = bookedByDate[appointment.date];

        // Prefer the appointment's actual start + saved duration.
        // This avoids stale/incorrect blocked_times arrays from old records.
        const startMinutes = timeToMinutes(appointment.time);
        const savedDuration = Number(appointment.duration);

        if (
            Number.isFinite(startMinutes) &&
            Number.isFinite(savedDuration) &&
            savedDuration > 0
        ) {
            const slotCount = Math.ceil(savedDuration * 2);

            for (let i = 0; i < slotCount; i++) {
                bookedTimes.push(startMinutes + i * 30);
            }

            return;
        }

        // Older records may not have a duration. Fall back to their
        // blocked_times array, or their single time field.
        let times = appointment.blocked_times;

        if (typeof times === "string") {
            try {
                const parsed = JSON.parse(times);
                times = Array.isArray(parsed) ? parsed : [times];
            } catch {
                times = times.split(",").map(value => value.trim()).filter(Boolean);
            }
        }

        if (!Array.isArray(times) || times.length === 0) {
            times = appointment.time ? [appointment.time] : [];
        }

        times.forEach(time => {
            const minutes = timeToMinutes(time);
            if (Number.isFinite(minutes)) {
                bookedTimes.push(minutes);
            }
        });
    });

    // Remove duplicate occupied half-hour values.
    Object.keys(bookedByDate).forEach(date => {
        bookedByDate[date] = [...new Set(bookedByDate[date])];
    });

    return bookedByDate;
}


/* =========================================================
   9. APPOINTMENT DURATION HELPERS
========================================================= */

// Only the actual service selection determines duration.
// Polish and design options do not add time.

function getServiceDuration(service) {
    if (!service) return 1;

    return serviceDurations[service] || 1;
}


// Calculate the primary service plus additional services.

function calculateAppointmentDuration(
    service,
    polish,
    design
) {
    let duration = getServiceDuration(service);

    selectedAdditionalServices.forEach(item => {
        duration += getServiceDuration(item.service);
    });

    return duration;
}


// Calculate every half-hour slot occupied by a booking.

function getAppointmentSlots(startTime, durationHours) {
    const slotCount = Math.ceil(durationHours * 2);

    const startMinutes = timeToMinutes(startTime);

    const slots = [];

    for (let index = 0; index < slotCount; index++) {
        slots.push(
            minutesToTime(startMinutes + index * 30)
        );
    }

    return slots;
}


// Convert booked times to comparable minute values.

function getBookedTimeSet(bookedTimes) {
    return new Set(
        (bookedTimes || [])
            .map(value => {
                // New availability loader returns minute numbers.
                if (typeof value === "number") return value;
                return timeToMinutes(value);
            })
            .filter(Number.isFinite)
    );
}


/* =========================================================
   10. DATE PICKER
========================================================= */

function initializeDatePicker() {
    const dateInput = document.getElementById("appointmentDate");

    if (!dateInput) {
        console.error("Calendar input #appointmentDate was not found.");
        return;
    }

    // If Flatpickr is available, use it. Otherwise use the browser's
    // native date picker so the calendar still appears.
    if (typeof window.flatpickr === "function") {
        if (datePicker) {
            datePicker.destroy();
        }

        dateInput.disabled = false;

        datePicker = window.flatpickr(dateInput, {
            dateFormat: "Y-m-d",
            minDate: "today",
            disable: [
                function (date) {
                    return isDateBlocked(getDateFromPickerDate(date));
                }
            ],
            onChange: async function (selectedDates, dateString) {
                selectedDate = dateString || "";
                selectedTime = "";

                if (dateString) {
                    await loadTimes(dateString);
                } else if (timeSlotsContainer) {
                    timeSlotsContainer.innerHTML = "";
                }
            }
        });

        return;
    }

    console.warn("Flatpickr did not load. Using the native date picker.");

    datePicker = null;
    dateInput.disabled = false;
    dateInput.type = "date";
    dateInput.min = getTodayString();

    if (dateInput.dataset.nativeDateHandlerBound !== "true") {
        dateInput.dataset.nativeDateHandlerBound = "true";

        dateInput.addEventListener("change", async function () {
            selectedDate = dateInput.value || "";
            selectedTime = "";

            if (selectedDate) {
                await loadTimes(selectedDate);
            } else if (timeSlotsContainer) {
                timeSlotsContainer.innerHTML = "";
            }
        });
    }
}


/* =========================================================
   11. DISPLAY AVAILABLE APPOINTMENT TIMES
========================================================= */

function renderTimeButtons(bookedTimes) {
    if (!timeSlotsContainer) return;

    timeSlotsContainer.innerHTML = "";

    if (!selectedDate) return;

    if (isDateBlocked(selectedDate)) {
        selectedTime = "";

        timeSlotsContainer.textContent =
            "This date is unavailable. Please choose another date.";

        return;
    }

    const bookedSet =
        getBookedTimeSet(bookedTimes);

    const service =
        document.getElementById("serviceSelect")?.value || "";

    const polish =
        document.getElementById("polishSelect")?.value || "";

    const design =
        document.getElementById("designSelect")?.value || "";

    const duration =
        calculateAppointmentDuration(
            service,
            polish,
            design
        );

    allTimes.forEach(time => {
        const startMinutes =
            timeToMinutes(time);

        const endMinutes =
            startMinutes + duration * 60;

        const appointmentSlots =
            getAppointmentSlots(time, duration);

        const button =
            document.createElement("button");

        button.type = "button";
        button.textContent = time;
        button.classList.add("time-slot");

        // Check for existing appointments
        // across the full appointment duration.
        const overlapsExistingBooking =
            appointmentSlots.some(slot =>
                bookedSet.has(timeToMinutes(slot))
            );

        // Check weekly restrictions against
        // the starting 30-minute slot only.
        const overlapsWeeklyOrStartBlock =
            appointmentOverlapsBlockedTime(
                selectedDate,
                time
            );

        // Check individual date-specific blocks
        // against the full appointment duration.
        const overlapsDateSpecificBlock =
            appointmentOverlapsDateSpecificBlock(
                selectedDate,
                startMinutes,
                endMinutes
            );

        const extendsPastClosing =
            endMinutes > CLOSING_MINUTES;

        const timeHasPassed =
            isPastTime(selectedDate, time);

        const unavailable =
            overlapsExistingBooking ||
            overlapsWeeklyOrStartBlock ||
            overlapsDateSpecificBlock ||
            extendsPastClosing ||
            timeHasPassed;

        if (unavailable) {
            button.disabled = true;
            button.classList.add("booked");

            if (selectedTime === time) {
                selectedTime = "";
            }

        } else {
            if (selectedTime === time) {
                button.classList.add("selected");
            }

            button.addEventListener(
                "click",
                function () {
                    document.querySelectorAll(".time-slot")
                        .forEach(slot => {
                            slot.classList.remove("selected");
                        });

                    button.classList.add("selected");

                    selectedTime = time;                }
            );
        }

        timeSlotsContainer.appendChild(button);
    });
}


/* =========================================================
   12. LOAD TIMES FOR SELECTED DATE
========================================================= */

async function loadTimes(
    dateString,
    preserveSelection = false
) {
    const requestNumber =
        ++availabilityRequestNumber;

    const previousTime =
        preserveSelection ? selectedTime : "";

    if (!preserveSelection) {
        selectedTime = "";
    }

    if (!timeSlotsContainer) return;

    timeSlotsContainer.innerHTML = "";

    if (!dateString) return;

    if (isDateBlocked(dateString)) {
        selectedTime = "";

        timeSlotsContainer.textContent =
            "This date is unavailable. Please choose another date.";

        return;
    }

    try {
        const booked = await getBookedAppointments();

        // Ignore outdated requests.
        if (
            requestNumber !== availabilityRequestNumber
        ) {
            return;
        }

        selectedTime = previousTime;

        renderTimeButtons(
            booked[dateString] || []
        );

    } catch (error) {
        console.error(
            "Unable to load appointment times:",
            error
        );

        timeSlotsContainer.textContent =
            "Unable to load appointment times. Please refresh and try again.";
    }
}


/* =========================================================
   13. ADDITIONAL SERVICES POPUP
========================================================= */

window.openAdditionalServicePopup = function () {
    const popup = document.getElementById(
        "additionalServicePopup"
    );

    if (popup) {
        popup.style.display = "flex";
    }
};


window.closeAdditionalServicePopup = function () {
    const popup = document.getElementById(
        "additionalServicePopup"
    );

    if (popup) {
        popup.style.display = "none";
    }
};


window.saveAdditionalServiceOptions = function () {
    const serviceElement = document.getElementById(
        "additionalServiceType"
    );

    const polishElement = document.getElementById(
        "additionalPolishSelect"
    );

    const designElement = document.getElementById(
        "additionalDesignSelect"
    );

    const detailsElement = document.getElementById(
        "additionalDesignDetails"
    );

    if (!serviceElement) {
        console.error(
            "Additional service field was not found."
        );

        return;
    }

    const service = serviceElement.value;

    const polish = polishElement
        ? polishElement.value
        : "";

    const design = designElement
        ? designElement.value
        : "";

    const designDetails = detailsElement
        ? detailsElement.value.trim()
        : "";

    if (!service) {
        alert("Please select an additional service.");
        return;
    }

    selectedAdditionalServices.push({
        service,
        polish,
        design,
        designDetails
    });

    renderAdditionalServices();

    serviceElement.value = "";

    if (polishElement) {
        polishElement.value = "";
    }

    if (designElement) {
        designElement.value = "";
    }

    if (detailsElement) {
        detailsElement.value = "";
    }

    window.closeAdditionalServicePopup();

    // Keep the selected appointment time if it
    // remains available after adding the service.
    if (selectedDate) {
        loadTimes(selectedDate, true);
    }
};


function renderAdditionalServices() {
    const container = document.getElementById(
        "selectedAdditionalServices"
    );

    if (!container) return;

    container.innerHTML = "";

    selectedAdditionalServices.forEach(
        (item, index) => {
            const wrapper =
                document.createElement("div");

            wrapper.className =
                "selected-additional-service";

            const info =
                document.createElement("div");

            info.className =
                "additional-service-info";

            const title =
                document.createElement("strong");

            title.textContent = item.service;

            const details =
                document.createElement("span");

            const detailParts = [
                item.polish,
                item.design,
                item.designDetails
            ].filter(Boolean);

            details.textContent =
                detailParts.length
                    ? " • " + detailParts.join(" • ")
                    : "";

            info.appendChild(title);
            info.appendChild(details);

            const removeButton =
                document.createElement("button");

            removeButton.type = "button";
            removeButton.textContent = "×";

            removeButton.setAttribute(
                "aria-label",
                `Remove ${item.service}`
            );

            removeButton.addEventListener(
                "click",
                function () {
                    window.removeAdditionalService(index);
                }
            );

            wrapper.appendChild(info);
            wrapper.appendChild(removeButton);

            container.appendChild(wrapper);
        }
    );
}


window.removeAdditionalService = function (index) {
    selectedAdditionalServices.splice(index, 1);

    renderAdditionalServices();

    if (selectedDate) {
        loadTimes(selectedDate, true);
    }
};


/* =========================================================
   14. BOOKING CONFIRMATION POPUP
========================================================= */

window.closePopup = function () {
    const popup = document.getElementById(
        "bookingPopup"
    );

    if (popup) {
        popup.style.display = "none";
    }
};


/* =========================================================
   15. BOOK APPOINTMENT
========================================================= */

window.bookAppointment = async function () {
    if (!supabaseClient) {
        alert("The booking system is not connected.");
        return;
    }

    try {
        // Verify customer login.
        const {
            data: { user },
            error: userError
        } = await supabaseClient.auth.getUser();

        if (userError || !user) {
            alert(
                "Please log in or create an account before booking."
            );

            window.location.href = "login.html";
            return;
        }

        // Get form fields.
        const nameElement =
            document.getElementById("clientName");

        const phoneElement =
            document.getElementById("clientPhone");

        const serviceElement =
            document.getElementById("serviceSelect");

        const polishElement =
            document.getElementById("polishSelect");

        const designElement =
            document.getElementById("designSelect");

        const name = nameElement
            ? nameElement.value.trim()
            : "";

        const phone = phoneElement
            ? phoneElement.value.trim()
            : "";

        const service = serviceElement
            ? serviceElement.value
            : "";

        const polish = polishElement
            ? polishElement.value
            : "";

        const design = designElement
            ? designElement.value
            : "";

        // Validate required fields.
        if (!name) {
            alert("Please enter your name.");
            return;
        }

        if (!phone) {
            alert("Please enter your phone number.");
            return;
        }

        if (!selectedDate || !selectedTime) {
            alert("Please select an appointment date and time.");
            return;
        }

        if (!service || !design) {
            alert("Please select a service and design.");
            return;
        }

        if (isPastTime(selectedDate, selectedTime)) {
            alert(
                "That time has already passed. Please choose another time."
            );

            await loadTimes(selectedDate);
            return;
        }

        // Refresh availability before saving.
        await loadAvailabilitySettings();

        // Check full date availability.
        if (isDateBlocked(selectedDate)) {
            alert(
                "This date is unavailable. Please choose another date."
            );

            await loadTimes(selectedDate);

            if (datePicker) {
                datePicker.redraw();
            }

            return;
        }

        // Calculate duration.
        // Design and polish selections do not add time.
        const duration =
            calculateAppointmentDuration(
                service,
                polish,
                design
            );

        const appointmentStart =
            timeToMinutes(selectedTime);

        const appointmentEnd =
            appointmentStart + duration * 60;

        const timesToBook =
            getAppointmentSlots(
                selectedTime,
                duration            );

        // Check closing time.
        if (appointmentEnd > CLOSING_MINUTES) {
            alert(
                "This appointment would extend beyond closing time. Please choose an earlier appointment."
            );

            return;
        }

        // Check the appointment starting slot
        // against weekly restrictions.
        if (
            appointmentOverlapsBlockedTime(
                selectedDate,
                selectedTime
            )
        ) {
            alert(
                "That appointment start time is unavailable. Please choose another time."
            );

            await loadTimes(selectedDate);
            return;
        }

        // Check individual date-specific blocks
        // against the entire appointment.
        if (
            appointmentOverlapsDateSpecificBlock(
                selectedDate,
                appointmentStart,
                appointmentEnd
            )
        ) {
            alert(
                "This appointment overlaps a blocked time. Please choose another time."
            );

            await loadTimes(selectedDate);
            return;
        }

        // Check existing appointments for conflicts
        // across the complete appointment duration.
        const bookedAppointments =
            await getBookedAppointments();

        const bookedTimes =
            bookedAppointments[selectedDate] || [];

        const bookedSet =
            getBookedTimeSet(bookedTimes);

        const hasBookingConflict =
            timesToBook.some(time =>
                bookedSet.has(timeToMinutes(time))
            );

        if (hasBookingConflict) {
            alert(
                "One or more of those time slots have already been booked. Please choose another time."
            );

            await loadTimes(selectedDate);
            return;
        }

        // Prepare appointment for Supabase.
        const appointment = {
            user_id: user.id,
            name: name,
            phone: phone,
            date: selectedDate,
            time: selectedTime,
            duration: duration,
            blocked_times: timesToBook,
            service: service,
            polish: polish,
            design: design,
            additional_services:
                selectedAdditionalServices,
            notes: "",
            status: "active",
            created_at: new Date().toISOString()
        };

        // Save appointment.
        const { error: insertError } =
            await supabaseClient
                .from("appointments")
                .insert([appointment]);

        if (insertError) {
            console.error(
                "Supabase booking error:",
                insertError
            );

            alert(
                insertError.message ||
                "Your appointment could not be saved. Please try again."
            );

            return;
        }

        // Show confirmation.
        const confirmationPopup =
            document.getElementById("bookingPopup");

        if (confirmationPopup) {
            confirmationPopup.style.display = "flex";
        } else {
            alert("Your appointment has been booked!");
        }

        // Reset form fields.
        if (nameElement) {
            nameElement.value = "";
        }

        if (phoneElement) {
            phoneElement.value = "";
        }

        if (serviceElement) {
            serviceElement.value = "";
        }

        if (polishElement) {
            polishElement.value = "";
        }

        if (designElement) {
            designElement.value = "";
        }

        // Reset booking selections.
        selectedDate = "";
        selectedTime = "";
        selectedAdditionalServices = [];

        renderAdditionalServices();

        const dateInput =
            document.getElementById("appointmentDate");

        if (dateInput) {
            dateInput.value = "";
        }

        if (datePicker) {
            datePicker.clear();
        }

        if (timeSlotsContainer) {
            timeSlotsContainer.innerHTML = "";
        }

    } catch (error) {
        console.error(
            "Booking error:",
            error
        );

        alert(
            "Something went wrong while booking. Please refresh the page and try again."
        );
    }
};


/* =========================================================
   16. MOBILE NAVIGATION
========================================================= */

function initializeMobileNavigation() {
    const nav = document.querySelector("nav");

    const menuButton =
        document.querySelector(".mobile-menu-btn");

    const scrollArrow =
        document.getElementById("scrollArrow");

    if (menuButton && nav) {
        menuButton.addEventListener(
            "click",
            function () {
                const isOpen =
                    nav.classList.toggle("mobile-open");

                document.body.classList.toggle(
                    "menu-open",
                    isOpen
                );

                menuButton.innerHTML =
                    isOpen ? "✕" : "☰";

                menuButton.setAttribute(
                    "aria-expanded",
                    String(isOpen)
                );
            }
        );
    }

    document.querySelectorAll("nav a").forEach(link => {
        link.addEventListener(
            "click",
            function () {
                if (nav) {
                    nav.classList.remove("mobile-open");
                }

                document.body.classList.remove("menu-open");

                if (menuButton) {
                    menuButton.innerHTML = "☰";

                    menuButton.setAttribute(
                        "aria-expanded",
                        "false"
                    );
                }
            }
        );
    });

    if (scrollArrow) {
        scrollArrow.addEventListener(
            "click",
            function () {
                document.body.style.overflow = "auto";

                document.body.classList.remove(
                    "lock-scroll"
                );
            }
        );
    }

    if (
        document.body.classList.contains("home-page")
    ) {
        document.body.style.overflow = "auto";
    }
}


/* =========================================================
   17. INITIALIZE BOOKING SYSTEM
========================================================= */

async function initializeBookingSystem() {
    initializeMobileNavigation();

    // Refresh references after DOM is ready. This also works if this
    // JavaScript file is loaded in the page <head>.
    timeSlotsContainer = document.getElementById("timeSlots");

    // The calendar must initialize BEFORE any Supabase request.
    // A network/table error must never prevent the calendar from showing.
    initializeDatePicker();

    // Initialize Supabase after the page has loaded, in case its script
    // was loaded after this file.
    initializeSupabaseClient();

    // Attach listeners once only.
    ["serviceSelect", "polishSelect", "designSelect"].forEach(id => {
        const element = document.getElementById(id);
        if (!element || element.dataset.bookingChangeBound === "true") return;

        element.dataset.bookingChangeBound = "true";
        element.addEventListener("change", function () {
            if (selectedDate) {
                loadTimes(selectedDate, true);
            }
        });
    });

    if (!supabaseClient) {
        console.error("Supabase JS did not load. The calendar is available, but booking data cannot be loaded.");
        if (timeSlotsContainer) {
            timeSlotsContainer.textContent = "Booking data is temporarily unavailable. Please refresh the page.";
        }
        return;
    }

    try {
        await loadAvailabilitySettings();

        if (datePicker && typeof datePicker.redraw === "function") {
            datePicker.redraw();
        }

        console.log("Eliana's Nail Studio availability loaded.");

        if (selectedDate) {
            await loadTimes(selectedDate, true);
        }
    } catch (error) {
        console.error("Could not load availability settings. Calendar remains enabled:", error);

        // Keep the calendar usable. Do not disable or destroy it just
        // because availability data failed to load.
        if (timeSlotsContainer) {
            timeSlotsContainer.textContent = "Availability could not be loaded. Please refresh the page or try again shortly.";
        }
    }
}


/* =========================================================
   18. START WHEN PAGE LOADS
========================================================= */

if (document.readyState === "loading") {
    document.addEventListener(
        "DOMContentLoaded",
        initializeBookingSystem
    );
} else {
    initializeBookingSystem();
}
