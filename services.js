
/* =========================================================
   ELIANA'S NAIL STUDIO
   BOOKING SYSTEM WITH AVAILABLE-DATES POPUP
========================================================= */

/* =========================
   1. SUPABASE
========================= */

const SUPABASE_URL =
  "https://kyonstvpolakjhrecqcj.supabase.co";

const SUPABASE_ANON_KEY =
  "sb_publishable_nsqFsxiE1238R9D4QZqiQA_bJfMioyd";

let supabaseClient = null;

function initializeSupabase() {
  if (
    !supabaseClient &&
    window.supabase &&
    typeof window.supabase.createClient === "function"
  ) {
    supabaseClient = window.supabase.createClient(
      SUPABASE_URL,
      SUPABASE_ANON_KEY
    );
  }

  return supabaseClient;
}

/* =========================
   2. BUSINESS SCHEDULE
========================= */

const WEEKLY_BLOCKING_START_DATE = "2026-11-16";

const PERMANENTLY_BLOCKED_WEEKDAYS = [0, 1, 2, 5];

const WEEKLY_BLOCKED_HOURS = {
  3: { start: "9:30 AM", end: "11:59 PM" },
  4: { start: "9:30 AM", end: "11:59 PM" }
};

const CLOSING_MINUTES = 20 * 60 + 30;

const allTimes = [];

for (let minutes = 9 * 60; minutes <= 20 * 60; minutes += 30) {
  allTimes.push(minutesToTime(minutes));
}

/*
  Only these service selections affect duration.
  Design and polish selections do not add time.
*/
const serviceDurations = {
  Manicure: 1.5,
  Pedicure: 2
};

/* =========================
   3. BOOKING STATE
========================= */

let selectedDate = "";
let selectedTime = "";
let selectedAdditionalServices = [];

let availabilityBlocks = [];
let databaseBlockedWeekdays = [];
let bookedAppointmentsCache = {};

let datePicker = null;
let timeSlotsContainer = null;

let availabilityRequestNumber = 0;

/* =========================
   4. DATE AND TIME HELPERS
========================= */

function timeToMinutes(time) {
  if (!time) return NaN;

  const value = String(time).trim();

  const sqlMatch = value.match(
    /^(\d{1,2}):(\d{2})(?::\d{2})?$/
  );

  if (sqlMatch) {
    return Number(sqlMatch[1]) * 60 + Number(sqlMatch[2]);
  }

  const displayMatch = value.match(
    /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i
  );

  if (!displayMatch) return NaN;

  let hour = Number(displayMatch[1]);
  const minute = Number(displayMatch[2]);
  const ampm = displayMatch[3].toUpperCase();

  if (ampm === "PM" && hour !== 12) hour += 12;
  if (ampm === "AM" && hour === 12) hour = 0;

  return hour * 60 + minute;
}

function minutesToTime(minutes) {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;

  const ampm = hour >= 12 ? "PM" : "AM";

  let displayHour = hour % 12;
  if (displayHour === 0) displayHour = 12;

  return `${displayHour}:${String(minute).padStart(2, "0")} ${ampm}`;
}

function getTodayString() {
  const date = new Date();

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function dateToString(date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");
}

function stringToDate(dateString) {
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function rangesOverlap(startA, endA, startB, endB) {
  return startA < endB && endA > startB;
}

function isPastTime(dateString, time) {
  if (dateString > getTodayString()) return false;
  if (dateString < getTodayString()) return true;

  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  return timeToMinutes(time) <= currentMinutes;
}

/* =========================
   5. LOAD DATABASE AVAILABILITY
========================= */

async function loadAvailabilitySettings() {
  const client = initializeSupabase();

  if (!client) {
    throw new Error("Supabase did not initialize.");
  }

  const [blocksResult, weekdaysResult] = await Promise.all([
    client
      .from("availability_blocks")
      .select("id, blocked_date, start_time, end_time, all_day, reason"),

    client
      .from("blocked_weekdays")
      .select("weekday, reason")
  ]);

  if (blocksResult.error) throw blocksResult.error;
  if (weekdaysResult.error) throw weekdaysResult.error;

  availabilityBlocks = blocksResult.data || [];

  databaseBlockedWeekdays = (weekdaysResult.data || [])
    .map(row => Number(row.weekday))
    .filter(day => Number.isInteger(day) && day >= 0 && day <= 6);
}

function getBlocksForDate(dateString) {
  return availabilityBlocks.filter(
    block => block.blocked_date === dateString
  );
}

function isDateBlocked(dateString) {
  if (!dateString) return true;

  const date = stringToDate(dateString);
  const weekday = date.getDay();

  if (dateString >= WEEKLY_BLOCKING_START_DATE) {
    if (PERMANENTLY_BLOCKED_WEEKDAYS.includes(weekday)) {
      return true;
    }

    if (databaseBlockedWeekdays.includes(weekday)) {
      return true;
    }
  }

  return getBlocksForDate(dateString).some(
    block => block.all_day === true
  );
}

/* =========================
   6. TIME BLOCKS
========================= */

function isWeeklyStartBlocked(dateString, startMinutes) {
  if (dateString < WEEKLY_BLOCKING_START_DATE) {
    return false;
  }

  const date = stringToDate(dateString);
  const weekday = date.getDay();

  const weeklyBlock = WEEKLY_BLOCKED_HOURS[weekday];

  if (!weeklyBlock) return false;

  // Wednesday and Thursday 9 AM starts are allowed.
  if (
    (weekday === 3 || weekday === 4) &&
    startMinutes === 9 * 60
  ) {
    return false;
  }

  const blockStart = timeToMinutes(weeklyBlock.start);
  const blockEnd = timeToMinutes(weeklyBlock.end);

  return rangesOverlap(
    startMinutes,
    startMinutes + 30,
    blockStart,
    blockEnd
  );
}

function isDateSpecificBlockOverlapping(
  dateString,
  startMinutes,
  endMinutes
) {
  return getBlocksForDate(dateString).some(block => {
    if (block.all_day === true) return true;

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

/* =========================
   7. EXISTING APPOINTMENTS
========================= */

async function loadBookedAppointments() {
  const client = initializeSupabase();

  if (!client) {
    throw new Error("Supabase is not connected.");
  }

  const { data, error } = await client
    .from("appointments")
    .select("date, time, duration, blocked_times, status");

  if (error) throw error;

  const booked = {};

  (data || []).forEach(appointment => {
    if (!appointment.date) return;

    const status = String(appointment.status || "").toLowerCase();

    if (
      ["cancelled", "canceled", "deleted", "declined", "rejected"]
        .includes(status)
    ) {
      return;
    }

    if (!booked[appointment.date]) {
      booked[appointment.date] = [];
    }

    const start = timeToMinutes(appointment.time);
    const duration = Number(appointment.duration);

    if (
      Number.isFinite(start) &&
      Number.isFinite(duration) &&
      duration > 0
    ) {
      const count = Math.ceil(duration * 2);

      for (let i = 0; i < count; i++) {
        booked[appointment.date].push(start + i * 30);
      }

      return;
    }

    let blockedTimes = appointment.blocked_times;

    if (typeof blockedTimes === "string") {
      try {
        blockedTimes = JSON.parse(blockedTimes);
      } catch {
        blockedTimes = blockedTimes.split(",");
      }
    }

    if (!Array.isArray(blockedTimes)) {
      blockedTimes = appointment.time ? [appointment.time] : [];
    }

    blockedTimes.forEach(time => {
      const value = timeToMinutes(time);

      if (Number.isFinite(value)) {
        booked[appointment.date].push(value);
      }
    });
  });

  Object.keys(booked).forEach(date => {
    booked[date] = [...new Set(booked[date])];
  });

  bookedAppointmentsCache = booked;

  return booked;
}

/* =========================
   8. APPOINTMENT DURATION
========================= */

function getServiceDuration(service) {
  return serviceDurations[service] || 1;
}

function calculateAppointmentDuration() {
  const service =
    document.getElementById("serviceSelect")?.value || "";

  let duration = getServiceDuration(service);

  selectedAdditionalServices.forEach(item => {
    duration += getServiceDuration(item.service);
  });

  return duration;
}

function getAppointmentSlots(startTime, duration) {
  const start = timeToMinutes(startTime);
  const count = Math.ceil(duration * 2);

  const slots = [];

  for (let i = 0; i < count; i++) {
    slots.push(start + i * 30);
  }

  return slots;
}

/* =========================
   9. CHECK TIME AVAILABILITY
========================= */

function isTimeAvailable(dateString, time, bookedTimes) {
  if (isDateBlocked(dateString)) return false;

  const start = timeToMinutes(time);
  const duration = calculateAppointmentDuration();
  const end = start + duration * 60;

  if (isPastTime(dateString, time)) return false;

  if (end > CLOSING_MINUTES) return false;

  if (isWeeklyStartBlocked(dateString, start)) {
    return false;
  }

  if (
    isDateSpecificBlockOverlapping(
      dateString,
      start,
      end
    )
  ) {
    return false;
  }

  const occupied = new Set(bookedTimes || []);
  const appointmentSlots = getAppointmentSlots(time, duration);

  if (appointmentSlots.some(slot => occupied.has(slot))) {
    return false;
  }

  return true;
}

function dateHasAvailableTimes(dateString) {
  if (isDateBlocked(dateString)) return false;

  const bookedTimes = bookedAppointmentsCache[dateString] || [];

  return allTimes.some(time =>
    isTimeAvailable(dateString, time, bookedTimes)
  );
}

/* =========================
   10. POPUP OPEN / CLOSE
========================= */

window.openAvailabilityPopup = async function () {
  const name = document.getElementById("clientName")?.value.trim();
  const phone = document.getElementById("clientPhone")?.value.trim();
  const service = document.getElementById("serviceSelect")?.value;

  if (!name) {
    alert("Please enter your name.");
    document.getElementById("clientName")?.focus();
    return;
  }

  if (!phone) {
    alert("Please enter your phone number.");
    document.getElementById("clientPhone")?.focus();
    return;
  }

  if (!service) {
    alert("Please select a service.");
    document.getElementById("serviceSelect")?.focus();
    return;
  }

  const popup = document.getElementById("availabilityPopup");

  if (!popup) {
    console.error("Availability popup not found.");
    return;
  }

  popup.classList.add("is-open");
  document.body.classList.add("lock-scroll");

  const message = document.getElementById("message");
  if (message) message.textContent = "Loading available dates...";

  try {
    await loadAvailabilitySettings();
    await loadBookedAppointments();

    if (datePicker) {
      datePicker.redraw();
    }

    if (message) message.textContent = "";
  } catch (error) {
    console.error("Unable to load availability:", error);

    if (message) {
      message.textContent =
        "Unable to load availability. Please try again.";
    }
  }
};

window.closeAvailabilityPopup = function () {
  const popup = document.getElementById("availabilityPopup");

  if (popup) {
    popup.classList.remove("is-open");
  }

  document.body.classList.remove("lock-scroll");
};

window.confirmSelectedDateTime = function () {
  if (!selectedDate || !selectedTime) {
    alert("Please choose an available date and time.");
    return;
  }

  const summary = document.getElementById(
    "selectedAppointmentSummary"
  );

  if (summary) {
    summary.textContent =
      `Selected: ${selectedDate} at ${selectedTime}`;
  }

  window.closeAvailabilityPopup();
};

/* =========================
   11. INITIALIZE CALENDAR
========================= */

function initializeDatePicker() {
  const input = document.getElementById("appointmentDate");

  if (!input) {
    console.error("Missing #appointmentDate input.");
    return;
  }

  if (typeof window.flatpickr !== "function") {
    console.error("Flatpickr did not load.");
    return;
  }

  if (datePicker) {
    datePicker.destroy();
  }

  datePicker = window.flatpickr(input, {
    inline: true,
    dateFormat: "Y-m-d",
    minDate: "today",
    disableMobile: true,

    disable: [
      function (date) {
        const dateString = dateToString(date);

        // Dates blocked by weekly or database rules.
        if (isDateBlocked(dateString)) return true;

        // Dates with no available appointment times.
        if (availabilityDataLoaded) {
          return !dateHasAvailableTimes(dateString);
        }

        return false;
      }
    ],

    onChange: async function (dates, dateString) {
      selectedDate = dateString || "";
      selectedTime = "";

      const summary = document.getElementById(
        "selectedAppointmentSummary"
      );

      if (summary) {
        summary.textContent = "No date or time selected.";
      }

      if (dateString) {
        await loadTimes(dateString);
      } else if (timeSlotsContainer) {
        timeSlotsContainer.innerHTML = "";
      }
    },

    onMonthChange: function () {
      datePicker.redraw();
    },

    onYearChange: function () {
      datePicker.redraw();
    }
  });
}

/* =========================
   12. RENDER AVAILABLE TIMES
========================= */

async function loadTimes(dateString) {
  const requestNumber = ++availabilityRequestNumber;

  if (!timeSlotsContainer) {
    timeSlotsContainer = document.getElementById("timeSlots");
  }

  if (!timeSlotsContainer) return;

  timeSlotsContainer.innerHTML = "";

  if (!dateString) return;

  if (isDateBlocked(dateString)) {
    timeSlotsContainer.textContent =
      "This date is unavailable. Please choose another date.";
    return;
  }

  try {
    await loadBookedAppointments();

    if (requestNumber !== availabilityRequestNumber) {
      return;
    }

    const bookedTimes =
      bookedAppointmentsCache[dateString] || [];

    allTimes.forEach(time => {
      const button = document.createElement("button");

      button.type = "button";
      button.textContent = time;
      button.className = "time-slot";

      const available = isTimeAvailable(
        dateString,
        time,
        bookedTimes
      );

      if (!available) {
        button.disabled = true;
        button.classList.add("booked");
      }

      button.addEventListener("click", function () {
        if (button.disabled) return;

        document.querySelectorAll(".time-slot")
          .forEach(slot => slot.classList.remove("selected"));

        button.classList.add("selected");
        selectedTime = time;
      });

      timeSlotsContainer.appendChild(button);
    });

    if (
      ![...timeSlotsContainer.querySelectorAll(".time-slot")]
        .some(button => !button.disabled)
    ) {
      timeSlotsContainer.textContent =
        "No appointment times are available on this date.";
    }
  } catch (error) {
    console.error("Unable to load appointment times:", error);

    timeSlotsContainer.textContent =
      "Unable to load appointment times. Please try again.";
  }
}

/* =========================
   13. ADDITIONAL SERVICES
========================= */

window.openAdditionalServicePopup = function () {
  const popup = document.getElementById("additionalServicePopup");

  if (popup) popup.style.display = "flex";
};

window.closeAdditionalServicePopup = function () {
  const popup = document.getElementById("additionalServicePopup");

  if (popup) popup.style.display = "none";
};

window.saveAdditionalServiceOptions = function () {
  const service =
    document.getElementById("additionalServiceType")?.value || "";

  const polish =
    document.getElementById("additionalPolishSelect")?.value || "";

  const design =
    document.getElementById("additionalDesignSelect")?.value || "";

  const details =
    document.getElementById("additionalDesignDetails")?.value.trim() || "";

  if (!service) {
    alert("Please select an additional service.");
    return;
  }

  selectedAdditionalServices.push({
    service,
    polish,
    design,
    designDetails: details
  });

  renderAdditionalServices();

  document.getElementById("additionalServiceType").value = "";
  document.getElementById("additionalPolishSelect").value = "";
  document.getElementById("additionalDesignSelect").value = "";

  const detailsInput = document.getElementById("additionalDesignDetails");
  if (detailsInput) detailsInput.value = "";

  window.closeAdditionalServicePopup();

  if (selectedDate) {
    loadTimes(selectedDate);
  }

  if (datePicker) {
    datePicker.redraw();
  }
};

function renderAdditionalServices() {
  const container = document.getElementById(
    "selectedAdditionalServices"
  );

  if (!container) return;

  container.innerHTML = "";

  selectedAdditionalServices.forEach((item, index) => {
    const wrapper = document.createElement("div");
    wrapper.className = "selected-additional-service";

    const label = document.createElement("span");

    const details = [
      item.polish,
      item.design,
      item.designDetails
    ].filter(Boolean);

    label.textContent =
      item.service + (details.length ? " • " + details.join(" • ") : "");

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.textContent = "×";
    removeButton.setAttribute("aria-label", "Remove additional service");

    removeButton.addEventListener("click", function () {
      selectedAdditionalServices.splice(index, 1);

      renderAdditionalServices();

      if (selectedDate) {
        loadTimes(selectedDate);
      }

      if (datePicker) {
        datePicker.redraw();
      }
    });

    wrapper.appendChild(label);
    wrapper.appendChild(removeButton);
    container.appendChild(wrapper);
  });
}

/* =========================
   14. BOOK APPOINTMENT
========================= */

window.bookAppointment = async function () {
  const client = initializeSupabase();

  if (!client) {
    alert("The booking system is not connected.");
    return;
  }

  const name =
    document.getElementById("clientName")?.value.trim() || "";

  const phone =
    document.getElementById("clientPhone")?.value.trim() || "";

  const service =
    document.getElementById("serviceSelect")?.value || "";

  const polish =
    document.getElementById("polishSelect")?.value || "";

  const design =
    document.getElementById("designSelect")?.value || "";

  if (!name || !phone) {
    alert("Please enter your name and phone number.");
    return;
  }

  if (!service || !design) {
    alert("Please select a service and design.");
    return;
  }

  if (!selectedDate || !selectedTime) {
    alert("Please choose an available date and time.");
    return;
  }

  try {
    const {
      data: { user },
      error: userError
    } = await client.auth.getUser();

    if (userError || !user) {
      alert("Please log in or create an account before booking.");
      window.location.href = "login.html";
      return;
    }

    await loadAvailabilitySettings();
    await loadBookedAppointments();

    const bookedTimes =
      bookedAppointmentsCache[selectedDate] || [];

    if (
      !isTimeAvailable(
        selectedDate,
        selectedTime,
        bookedTimes
      )
    ) {
      alert(
        "That date or time is no longer available. Please choose another."
      );

      await loadTimes(selectedDate);

      if (datePicker) {
        datePicker.redraw();
      }

      return;
    }

    const duration = calculateAppointmentDuration();

    const timesToBook = getAppointmentSlots(
      selectedTime,
      duration
    ).map(minutesToTime);

    const appointment = {
      user_id: user.id,
      name,
      phone,
      date: selectedDate,
      time: selectedTime,
      duration,
      blocked_times: timesToBook,
      service,
      polish,
      design,
      additional_services: selectedAdditionalServices,
      notes: "",
      status: "active",
      created_at: new Date().toISOString()
    };

    const { error } = await client
      .from("appointments")
      .insert([appointment]);

    if (error) {
      console.error("Booking insert error:", error);
      alert(error.message || "Your appointment could not be booked.");
      return;
    }

    const successPopup = document.getElementById("bookingPopup");

    if (successPopup) {
      successPopup.style.display = "flex";
    } else {
      alert("Your appointment has been booked!");
    }

    resetBookingForm();
  } catch (error) {
    console.error("Booking error:", error);

    alert(
      "Something went wrong while booking. Please try again."
    );
  }
};

function resetBookingForm() {
  [
    "clientName",
    "clientPhone",
    "serviceSelect",
    "polishSelect",
    "designSelect"
  ].forEach(id => {
    const element = document.getElementById(id);

    if (element) {
      element.value = "";
    }
  });

  selectedDate = "";
  selectedTime = "";
  selectedAdditionalServices = [];

  renderAdditionalServices();

  if (datePicker) {
    datePicker.clear();
  }

  if (timeSlotsContainer) {
    timeSlotsContainer.innerHTML = "";
  }

  const summary = document.getElementById(
    "selectedAppointmentSummary"
  );

  if (summary) {
    summary.textContent = "No date or time selected.";
  }

  window.closeAvailabilityPopup();
}

window.closePopup = function () {
  const popup = document.getElementById("bookingPopup");

  if (popup) {
    popup.style.display = "none";
  }
};

/* =========================
   15. MOBILE MENU
========================= */

window.toggleMenu = function () {
  const nav = document.querySelector("nav");
  const button = document.querySelector(".mobile-menu-btn");

  if (!nav || !button) return;

  const open = nav.classList.toggle("mobile-open");

  document.body.classList.toggle("menu-open", open);

  button.innerHTML = open ? "✕" : "☰";
  button.setAttribute("aria-expanded", String(open));
};

/* =========================
   16. INITIALIZE
========================= */

async function initializeBookingSystem() {
  initializeSupabase();

  timeSlotsContainer = document.getElementById("timeSlots");

  initializeDatePicker();

  try {
    await loadAvailabilitySettings();
    await loadBookedAppointments();

    availabilityDataLoaded = true;

    if (datePicker) {
      datePicker.redraw();
    }
  } catch (error) {
    console.error("Availability initialization error:", error);
  }

  document.querySelectorAll("nav a").forEach(link => {
    link.addEventListener("click", function () {
      document.querySelector("nav")?.classList.remove("mobile-open");
      document.body.classList.remove("menu-open");

      const button = document.querySelector(".mobile-menu-btn");

      if (button) {
        button.innerHTML = "☰";
        button.setAttribute("aria-expanded", "false");
      }
    });
  });
}

let availabilityDataLoaded = false;

if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    initializeBookingSystem
  );
} else {
  initializeBookingSystem();
}
