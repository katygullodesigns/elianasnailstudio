
/* =========================================================
   ELIANA'S NAIL STUDIO
   COMPLETE BOOKING SYSTEM
========================================================= */

/* =========================
   1. SUPABASE
========================= */

const SUPABASE_URL =
  "https://kyonstvpolakjhrecqcj.supabase.co";

const SUPABASE_ANON_KEY =
  "sb_publishable_nsqFsxiE1238R9D4QZqiQA_bJfMioyd";

const supabaseClient = window.supabase.createClient(
  SUPABASE_URL,
  SUPABASE_ANON_KEY
);


/* =========================
   2. BOOKING SETTINGS
========================= */

const WEEKLY_BLOCKING_START_DATE = "2026-11-16";

const CLOSING_MINUTES = 20 * 60 + 30;

const serviceDurations = {
  Manicure: 1.5,
  Pedicure: 2
};

const CLOSED_DAYS = [0, 1, 2, 5];
// Sunday, Monday, Tuesday, Friday

const allTimes = [];

for (let minutes = 9 * 60; minutes <= 20 * 60; minutes += 30) {
  allTimes.push(minutes);
}


/* =========================
   3. GLOBAL VARIABLES
========================= */

let datePicker = null;

let selectedDate = null;
let selectedTime = null;

let availabilityBlocks = [];
let databaseBlockedWeekdays = [];
let bookedAppointments = [];

let availabilityDataLoaded = false;
let selectedAdditionalServices = [];


/* =========================
   4. HELPER FUNCTIONS
========================= */

function getElement(id) {
  return document.getElementById(id);
}

function getDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function parseTime(time) {
  if (typeof time === "number") return time;

  if (!time) return 0;

  const value = String(time).trim().toUpperCase();

  const match = value.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/);

  if (!match) return 0;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const period = match[3];

  if (period === "PM" && hours !== 12) hours += 12;
  if (period === "AM" && hours === 12) hours = 0;

  return hours * 60 + minutes;
}

function formatTime(minutes) {
  const hours24 = Math.floor(minutes / 60);
  const mins = minutes % 60;

  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;

  return `${hours12}:${String(mins).padStart(2, "0")} ${period}`;
}

function getAppointmentDuration() {
  const mainService = getElement("serviceSelect")?.value;

  let duration = serviceDurations[mainService] || 0;

  selectedAdditionalServices.forEach(service => {
    const type = typeof service === "string"
      ? service
      : service.type || service.service;

    duration += serviceDurations[type] || 0;
  });

  return duration;
}

function getSelectedServiceDetails() {
  return {
    service: getElement("serviceSelect")?.value || "",
    polish: getElement("polishSelect")?.value || "",
    design: getElement("designSelect")?.value || ""
  };
}

function showMessage(message, isError = true) {
  const element = getElement("message");

  if (!element) return;

  element.textContent = message;
  element.style.color = isError ? "#b00020" : "inherit";
}


/* =========================
   5. LOAD AVAILABILITY DATA
========================= */

async function loadAvailabilitySettings() {
  const [blocksResult, weekdaysResult] = await Promise.all([
    supabaseClient
      .from("availability_blocks")
      .select("id, blocked_date, start_time, end_time, all_day, reason"),

    supabaseClient
      .from("blocked_weekdays")
      .select("weekday, reason")
  ]);

  if (blocksResult.error) {
    throw blocksResult.error;
  }

  if (weekdaysResult.error) {
    throw weekdaysResult.error;
  }

  availabilityBlocks = blocksResult.data || [];

  databaseBlockedWeekdays = (weekdaysResult.data || [])
    .map(item => Number(item.weekday));
}


async function loadBookedAppointments() {
  const result = await supabaseClient
    .from("appointments")
    .select("date, time, duration, blocked_times, status");

  if (result.error) {
    throw result.error;
  }

  bookedAppointments = (result.data || []).filter(appointment => {
    const status = String(appointment.status || "").toLowerCase();

    return !["cancelled", "canceled", "declined"].includes(status);
  });
}


/* =========================
   6. DATE AVAILABILITY
========================= */

function isDateBlocked(dateString) {
  const date = new Date(`${dateString}T12:00:00`);
  const weekday = date.getDay();

  const isNewSchedule = dateString >= WEEKLY_BLOCKING_START_DATE;

  // New weekly schedule
  if (isNewSchedule) {
    if (CLOSED_DAYS.includes(weekday)) {
      return true;
    }

    // Wednesday, Thursday and Saturday are available
    // according to their specific start-time rules.
  } else {
    if (databaseBlockedWeekdays.includes(weekday)) {
      return true;
    }
  }

  // Check all-day date-specific blocks
  const allDayBlock = availabilityBlocks.some(block => {
    return (
      block.blocked_date === dateString &&
      block.all_day === true
    );
  });

  return allDayBlock;
}


function isWeeklyStartBlocked(dateString, startMinutes) {
  if (dateString < WEEKLY_BLOCKING_START_DATE) {
    return false;
  }

  const date = new Date(`${dateString}T12:00:00`);
  const weekday = date.getDay();

  // Wednesday: 9 AM only
  if (weekday === 3) {
    return startMinutes !== 9 * 60;
  }

  // Thursday: 9 AM only
  if (weekday === 4) {
    return startMinutes !== 9 * 60;
  }

  // Saturday: 9 AM through 8 PM
  if (weekday === 6) {
    return startMinutes < 9 * 60 || startMinutes > 20 * 60;
  }

  return true;
}


/* =========================
   7. TIME CONFLICT CHECKING
========================= */

function hasAvailabilityBlock(dateString, startMinutes, endMinutes) {
  return availabilityBlocks.some(block => {
    if (block.blocked_date !== dateString) {
      return false;
    }

    if (block.all_day === true) {
      return true;
    }

    const blockedStart = parseTime(block.start_time);
    const blockedEnd = parseTime(block.end_time);

    return (
      startMinutes < blockedEnd &&
      endMinutes > blockedStart
    );
  });
}


function hasAppointmentConflict(dateString, startMinutes, endMinutes) {
  return bookedAppointments.some(appointment => {
    if (appointment.date !== dateString) {
      return false;
    }

    const appointmentStart = parseTime(appointment.time);

    let appointmentEnd =
      appointmentStart + Number(appointment.duration || 0) * 60;

    // Also honor any explicitly stored blocked time values
    const blockedTimes = appointment.blocked_times;

    if (Array.isArray(blockedTimes)) {
      const blockedMinutes = blockedTimes
        .map(parseTime)
        .filter(value => value > 0);

      if (blockedMinutes.length) {
        appointmentEnd = Math.max(
          appointmentEnd,
          Math.max(...blockedMinutes) + 30
        );
      }
    }

    return (
      startMinutes < appointmentEnd &&
      endMinutes > appointmentStart
    );
  });
}


function isTimeAvailable(dateString, startMinutes) {
  const duration = getAppointmentDuration();

  if (!duration) return false;

  const endMinutes = startMinutes + duration * 60;

  // Must finish before closing
  if (endMinutes > CLOSING_MINUTES) {
    return false;
  }

  if (isWeeklyStartBlocked(dateString, startMinutes)) {
    return false;
  }

  if (
    hasAvailabilityBlock(
      dateString,
      startMinutes,
      endMinutes
    )
  ) {
    return false;
  }

  if (
    hasAppointmentConflict(
      dateString,
      startMinutes,
      endMinutes
    )
  ) {
    return false;
  }

  return true;
}


function dateHasAvailableTimes(dateString) {
  if (isDateBlocked(dateString)) {
    return false;
  }

  return allTimes.some(time => {
    return isTimeAvailable(dateString, time);
  });
}


/* =========================
   8. CALENDAR
========================= */

function initializeDatePicker() {
  const input = getElement("appointmentDate");

  if (!input) {
    console.error("Could not find #appointmentDate.");
    return;
  }

  if (typeof flatpickr === "undefined") {
    console.error("Flatpickr is not loaded.");
    showMessage("The calendar could not load. Please refresh the page.");
    return;
  }

  if (datePicker) {
    datePicker.destroy();
  }

  datePicker = flatpickr(input, {
    inline: true,
    dateFormat: "Y-m-d",
    minDate: "today",
    disableMobile: true,

    disable: [
      function(date) {
        if (!availabilityDataLoaded) {
          return false;
        }

        const dateString = getDateString(date);

        return !dateHasAvailableTimes(dateString);
      }
    ],

    onChange: function(selectedDates, dateString) {
      selectedDate = dateString;
      selectedTime = null;

      loadTimes(dateString);
    }
  });

  datePicker.redraw();
}


/* =========================
   9. DISPLAY AVAILABLE TIMES
========================= */

function loadTimes(dateString) {
  const container = getElement("timeSlots");

  if (!container) {
    console.error("Could not find #timeSlots.");
    return;
  }

  container.innerHTML = "";
  selectedTime = null;

  const heading = document.createElement("h3");
  heading.textContent = "Available Times";
  container.appendChild(heading);

  if (isDateBlocked(dateString)) {
    const message = document.createElement("p");
    message.textContent = "No appointments are available on this date.";
    container.appendChild(message);
    return;
  }

  const availableTimes = allTimes.filter(time => {
    return isTimeAvailable(dateString, time);
  });

  if (availableTimes.length === 0) {
    const message = document.createElement("p");
    message.textContent = "No available times for this date.";
    container.appendChild(message);
    return;
  }

  const buttonContainer = document.createElement("div");
  buttonContainer.className = "time-slot-list";

  availableTimes.forEach(time => {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "time-slot";
    button.textContent = formatTime(time);

    button.addEventListener("click", function() {
      document
        .querySelectorAll(".time-slot")
        .forEach(slot => slot.classList.remove("selected"));

      button.classList.add("selected");

      selectedTime = formatTime(time);
    });

    buttonContainer.appendChild(button);
  });

  container.appendChild(buttonContainer);
}


/* =========================
   10. OPEN AVAILABILITY POPUP
========================= */

window.openAvailabilityPopup = async function() {
  const name = getElement("clientName")?.value.trim();
  const phone = getElement("clientPhone")?.value.trim();
  const service = getElement("serviceSelect")?.value;

  if (!name || !phone || !service) {
    alert("Please enter your name, phone number, and service first.");
    return;
  }

  const popup = getElement("availabilityPopup");

  if (!popup) {
    console.error("Availability popup element is missing.");
    alert("The availability popup could not be found.");
    return;
  }

  popup.classList.add("is-open");
  popup.style.display = "flex";

  document.body.classList.add("lock-scroll");

  const timesContainer = getElement("timeSlots");

  if (timesContainer) {
    timesContainer.innerHTML = "<p>Loading available times...</p>";
  }

  try {
    availabilityDataLoaded = false;

    await loadAvailabilitySettings();
    await loadBookedAppointments();

    availabilityDataLoaded = true;

    initializeDatePicker();

    if (timesContainer) {
      timesContainer.innerHTML =
        "<p>Please select an available date on the calendar.</p>";
    }

  } catch (error) {
    console.error("Availability loading error:", error);

    if (timesContainer) {
      timesContainer.innerHTML =
        "<p>Unable to load availability. Please refresh and try again.</p>";
    }
  }
};


/* =========================
   11. CLOSE AVAILABILITY POPUP
========================= */

window.closeAvailabilityPopup = function() {
  const popup = getElement("availabilityPopup");

  if (popup) {
    popup.classList.remove("is-open");
    popup.style.display = "none";
  }

  document.body.classList.remove("lock-scroll");
};


/* =========================
   12. CONFIRM DATE AND TIME
========================= */

window.confirmSelectedDateTime = function() {
  if (!selectedDate) {
    alert("Please select a date.");
    return;
  }

  if (!selectedTime) {
    alert("Please select an available time.");
    return;
  }

  const summary = getElement("selectedAppointmentSummary");

  if (summary) {
    const date = new Date(`${selectedDate}T12:00:00`);

    const readableDate = date.toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric"
    });

    summary.textContent =
      `${readableDate} at ${selectedTime}`;

    summary.style.display = "block";
  }

  closeAvailabilityPopup();
};


/* =========================
   13. ADDITIONAL SERVICES
========================= */

window.openAdditionalServicePopup = function() {
  const popup = getElement("additionalServicePopup");

  if (popup) {
    popup.style.display = "flex";
    popup.classList.add("is-open");
  }
};


window.closeAdditionalServicePopup = function() {
  const popup = getElement("additionalServicePopup");

  if (popup) {
    popup.style.display = "none";
    popup.classList.remove("is-open");
  }
};


window.saveAdditionalServiceOptions = function() {
  const type = getElement("additionalServiceType")?.value;

  if (!type) {
    alert("Please select an additional service.");
    return;
  }

  const polish =
    getElement("additionalPolishSelect")?.value || "";

  const design =
    getElement("additionalDesignSelect")?.value || "";

  const details =
    getElement("additionalDesignDetails")?.value || "";

  selectedAdditionalServices.push({
    type,
    polish,
    design,
    details
  });

  renderAdditionalServices();

  closeAdditionalServicePopup();

  // Do not reset the selected date/time automatically.
};


function renderAdditionalServices() {
  const container = getElement("selectedAdditionalServices");

  if (!container) return;

  container.innerHTML = "";

  selectedAdditionalServices.forEach((service, index) => {
    const item = document.createElement("div");
    item.className = "additional-service-item";

    const description = document.createElement("span");

    description.textContent = [
      service.type,
      service.polish,
      service.design,
      service.details
    ].filter(Boolean).join(" - ");

    const removeButton = document.createElement("button");

    removeButton.type = "button";
    removeButton.textContent = "Remove";

    removeButton.addEventListener("click", function() {
      selectedAdditionalServices.splice(index, 1);
      renderAdditionalServices();

      // Refresh availability because the appointment duration changed.
      selectedTime = null;

      if (datePicker && selectedDate) {
        loadTimes(selectedDate);
      }
    });

    item.appendChild(description);
    item.appendChild(removeButton);

    container.appendChild(item);
  });
}


/* =========================
   14. BOOK APPOINTMENT
========================= */

window.bookAppointment = async function() {
  const name = getElement("clientName")?.value.trim();
  const phone = getElement("clientPhone")?.value.trim();

  const serviceDetails = getSelectedServiceDetails();

  const summary = getElement("selectedAppointmentSummary");

  if (!name || !phone) {
    showMessage("Please enter your name and phone number.");
    return;
  }

  if (!serviceDetails.service) {
    showMessage("Please select a service.");
    return;
  }

  if (!selectedDate || !selectedTime) {
    showMessage("Please select an available date and time.");
    return;
  }

  const duration = getAppointmentDuration();

  if (!duration) {
    showMessage("Unable to calculate appointment duration.");
    return;
  }

  const startMinutes = parseTime(selectedTime);
  const endMinutes = startMinutes + duration * 60;

  if (
    isDateBlocked(selectedDate) ||
    !isTimeAvailable(selectedDate, startMinutes)
  ) {
    showMessage("That appointment time is no longer available. Please select another time.");
    return;
  }

  if (endMinutes > CLOSING_MINUTES) {
    showMessage("This appointment would finish after closing time.");
    return;
  }

  try {
    const { data: authData, error: authError } =
      await supabaseClient.auth.getUser();

    if (authError) {
      throw authError;
    }

    const user = authData?.user;

    if (!user) {
      window.location.href = "login.html";
      return;
    }

    // Refresh existing appointments before saving.
    await loadBookedAppointments();

    if (!isTimeAvailable(selectedDate, startMinutes)) {
      showMessage("Sorry, that time was just booked. Please choose another time.");
      return;
    }

    const blockedTimes = [];

    for (
      let time = startMinutes;
      time < endMinutes;
      time += 30
    ) {
      blockedTimes.push(formatTime(time));
    }

    const appointmentData = {
      user_id: user.id,
      name,
      phone,
      date: selectedDate,
      time: selectedTime,
      duration,
      blocked_times: blockedTimes,
      service: serviceDetails.service,
      polish: serviceDetails.polish,
      design: serviceDetails.design,
      additional_services: selectedAdditionalServices,
      notes: "",
      status: "pending",
      created_at: new Date().toISOString()
    };

    const { error } = await supabaseClient
      .from("appointments")
      .insert([appointmentData]);

    if (error) {
      throw error;
    }

    // Show confirmation popup
    const bookingPopup = getElement("bookingPopup");

    if (bookingPopup) {
      bookingPopup.style.display = "flex";
      bookingPopup.classList.add("is-open");
    }

    showMessage("", false);

  } catch (error) {
    console.error("Booking error:", error);

    showMessage(
      error.message || "Unable to complete your booking. Please try again."
    );
  }
};


/* =========================
   15. CLOSE BOOKING POPUP
========================= */

window.closePopup = function() {
  const popup = getElement("bookingPopup");

  if (popup) {
    popup.style.display = "none";
    popup.classList.remove("is-open");
  }

  window.location.reload();
};


/* =========================
   16. MOBILE NAVIGATION
========================= */

window.toggleMenu = function() {
  const menu = getElement("navLinks");

  if (menu) {
    menu.classList.toggle("active");
  }
};


/* =========================
   17. INITIALIZE BOOKING
========================= */

document.addEventListener("DOMContentLoaded", function() {
  console.log("Eliana's Nail Studio booking system loaded.");

  // Make sure the availability button has a working click handler,
  // even if the HTML inline onclick is removed.
  const availabilityButton =
    getElement("checkAvailableDatesButton");

  if (availabilityButton) {
    availabilityButton.addEventListener("click", function(event) {
      event.preventDefault();
      window.openAvailabilityPopup();
    });
  } else {
    console.error("Check Available Dates button was not found.");
  }

  // Prevent form submission from refreshing the page.
  const bookingForm = getElement("bookingForm");

  if (bookingForm) {
    bookingForm.addEventListener("submit", function(event) {
      event.preventDefault();
    });
  }

  console.log("Booking system initialization complete.");
});
