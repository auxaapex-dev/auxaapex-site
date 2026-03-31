
async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    credentials: "same-origin",
    ...options
  });
  const data = await response.json().catch(() => ({ ok: false, message: "Unexpected response." }));
  if (!response.ok) throw new Error(data.message || "Request failed.");
  return data;
}

function setMessage(id, text, isError = false) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.classList.remove("hidden");
  el.style.background = isError ? "#fde8ec" : "#eef6ff";
  el.style.border = isError ? "1px solid #f1b6c0" : "1px solid #cbe0ff";
}

function clearMessage(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = "";
  el.classList.add("hidden");
}

function toggleMenu() {
  const nav = document.getElementById("primaryNav");
  if (nav) nav.classList.toggle("open");
}

async function logoutUser() {
  await api("/api/logout", { method: "POST" });
  window.location.href = "/login.html";
}

async function protectPage({ admin = false } = {}) {
  try {
    const session = await api("/api/session");
    if (!session.authenticated) {
      window.location.href = "/login.html";
      return null;
    }
    if (admin && session.user.role !== "admin") {
      window.location.href = "/dashboard.html";
      return null;
    }
    return session.user;
  } catch {
    window.location.href = "/login.html";
    return null;
  }
}

function bindPasswordForm(formId, messageId) {
  const form = document.getElementById(formId);
  if (!form || form.dataset.bound) return;
  form.dataset.bound = "true";

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearMessage(messageId);
    try {
      const formData = new FormData(form);
      const data = await api("/api/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: formData.get("currentPassword"),
          newPassword: formData.get("newPassword"),
          confirmPassword: formData.get("confirmPassword")
        })
      });
      setMessage(messageId, data.message);
      form.reset();
    } catch (error) {
      setMessage(messageId, error.message, true);
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  const year = document.getElementById("yearStamp");
  if (year) year.textContent = new Date().getFullYear();

  const loginForm = document.getElementById("loginForm");
  if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearMessage("loginMessage");
      try {
        const form = new FormData(loginForm);
        const data = await api("/api/login", {
          method: "POST",
          body: JSON.stringify({
            email: form.get("email"),
            password: form.get("password")
          })
        });
        window.location.href = data.user.role === "admin" ? "/admin.html" : "/dashboard.html";
      } catch (error) {
        setMessage("loginMessage", error.message, true);
      }
    });
  }

  const registerForm = document.getElementById("registerForm");
  if (registerForm) {
    registerForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearMessage("registerMessage");
      try {
        const form = new FormData(registerForm);
        await api("/api/register", {
          method: "POST",
          body: JSON.stringify({
            fullName: form.get("fullName"),
            email: form.get("email"),
            phone: form.get("phone"),
            password: form.get("password")
          })
        });
        window.location.href = "/dashboard.html";
      } catch (error) {
        setMessage("registerMessage", error.message, true);
      }
    });
  }

  const contactForm = document.getElementById("contactForm");
  if (contactForm) {
    contactForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearMessage("contactMessage");
      try {
        const form = new FormData(contactForm);
        const data = await api("/api/contact", {
          method: "POST",
          body: JSON.stringify({
            fullName: form.get("fullName"),
            email: form.get("email"),
            phone: form.get("phone"),
            messageType: form.get("messageType"),
            message: form.get("message")
          })
        });
        setMessage("contactMessage", data.message);
        contactForm.reset();
      } catch (error) {
        setMessage("contactMessage", error.message, true);
      }
    });
  }

  const bookingForm = document.getElementById("bookingForm");
  if (bookingForm) {
    bookingForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      clearMessage("bookingMessage");
      try {
        const form = new FormData(bookingForm);
        const data = await api("/api/book", {
          method: "POST",
          body: JSON.stringify({
            appointmentType: form.get("appointmentType"),
            date: form.get("date"),
            time: form.get("time"),
            notes: form.get("notes")
          })
        });
        setMessage("bookingMessage", data.message);
        bookingForm.reset();
      } catch (error) {
        setMessage("bookingMessage", error.message, true);
      }
    });
  }

  bindPasswordForm("passwordForm", "passwordMessage");
  bindPasswordForm("adminPasswordForm", "adminPasswordMessage");
});

async function loadDashboard() {
  const user = await protectPage();
  if (!user) return;
  const nameEl = document.getElementById("dashboardName");
  if (nameEl) nameEl.textContent = user.fullName;

  try {
    const data = await api("/api/my-data");
    const appts = document.getElementById("appointmentsBody");
    const assigns = document.getElementById("assignmentsBody");

    if (appts) {
      appts.innerHTML = data.appointments.length ? data.appointments.map(item => `
        <tr>
          <td>${item.appointment_type}</td>
          <td>${item.date}</td>
          <td>${item.time}</td>
          <td><span class="status ${item.status}">${item.status}</span></td>
          <td>${item.notes || ""}</td>
        </tr>
      `).join("") : `<tr><td colspan="5">No appointments yet.</td></tr>`;
    }

    if (assigns) {
      assigns.innerHTML = data.assignments.length ? data.assignments.map(item => `
        <tr>
          <td>${item.title}</td>
          <td>${item.details || ""}</td>
          <td><span class="status">${item.status}</span></td>
          <td>${item.due_date || ""}</td>
        </tr>
      `).join("") : `<tr><td colspan="4">No assignments yet.</td></tr>`;
    }
  } catch (error) {
    setMessage("dashboardMessage", error.message, true);
  }
}

async function loadAdmin() {
  const user = await protectPage({ admin: true });
  if (!user) return;
  const adminName = document.getElementById("adminName");
  if (adminName) adminName.textContent = user.fullName;

  try {
    const data = await api("/api/admin/overview");
    const clientSelect = document.getElementById("userId");
    const clientsBody = document.getElementById("clientsBody");
    const appointmentsBody = document.getElementById("adminAppointmentsBody");
    const contactsBody = document.getElementById("contactsBody");

    if (clientSelect) {
      clientSelect.innerHTML = data.clients
        .filter(c => c.role === "client")
        .map(c => `<option value="${c.id}">${c.full_name} - ${c.email}</option>`)
        .join("");
    }

    if (clientsBody) {
      clientsBody.innerHTML = data.clients.length ? data.clients.map(c => `
        <tr>
          <td>${c.full_name}</td>
          <td>${c.email}</td>
          <td>${c.role}</td>
          <td>${c.phone || ""}</td>
          <td>${new Date(c.created_at).toLocaleDateString()}</td>
        </tr>
      `).join("") : `<tr><td colspan="5">No clients found.</td></tr>`;
    }

    if (appointmentsBody) {
      appointmentsBody.innerHTML = data.appointments.length ? data.appointments.map(a => `
        <tr>
          <td>${a.full_name}<br><span class="muted">${a.email}</span></td>
          <td>${a.appointment_type}</td>
          <td>${a.date}</td>
          <td>${a.time}</td>
          <td>${a.notes || ""}</td>
          <td><span class="status ${a.status}">${a.status}</span></td>
          <td>
            <button class="button success" onclick="updateAppointmentStatus(${a.id}, 'approved')">Approve</button>
            <button class="button secondary" onclick="updateAppointmentStatus(${a.id}, 'completed')">Complete</button>
            <button class="button danger" onclick="updateAppointmentStatus(${a.id}, 'declined')">Decline</button>
          </td>
        </tr>
      `).join("") : `<tr><td colspan="7">No appointment requests yet.</td></tr>`;
    }

    if (contactsBody) {
      contactsBody.innerHTML = data.contacts.length ? data.contacts.map(c => `
        <tr>
          <td>${c.full_name}<br><span class="muted">${c.email}</span></td>
          <td>${c.message_type}</td>
          <td>${c.phone || ""}</td>
          <td>${c.message}</td>
          <td><span class="status ${c.status}">${c.status}</span></td>
          <td>
            <button class="button secondary" onclick="updateContactStatus(${c.id}, 'reviewed')">Mark Reviewed</button>
            <button class="button success" onclick="updateContactStatus(${c.id}, 'closed')">Close</button>
          </td>
        </tr>
      `).join("") : `<tr><td colspan="6">No contact messages yet.</td></tr>`;
    }

    const assignmentForm = document.getElementById("assignmentForm");
    if (assignmentForm && !assignmentForm.dataset.bound) {
      assignmentForm.dataset.bound = "true";
      assignmentForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        clearMessage("assignmentMessage");
        try {
          const form = new FormData(assignmentForm);
          const data = await api("/api/admin/assignments", {
            method: "POST",
            body: JSON.stringify({
              userId: form.get("userId"),
              title: form.get("title"),
              details: form.get("details"),
              status: form.get("status"),
              dueDate: form.get("dueDate")
            })
          });
          setMessage("assignmentMessage", data.message);
          assignmentForm.reset();
          await loadAdmin();
        } catch (error) {
          setMessage("assignmentMessage", error.message, true);
        }
      });
    }

  } catch (error) {
    setMessage("adminMessage", error.message, true);
  }
}

async function updateAppointmentStatus(id, status) {
  try {
    await api(`/api/admin/appointments/${id}/status`, {
      method: "POST",
      body: JSON.stringify({ status })
    });
    await loadAdmin();
  } catch (error) {
    setMessage("adminMessage", error.message, true);
  }
}

async function updateContactStatus(id, status) {
  try {
    await api(`/api/admin/contacts/${id}/status`, {
      method: "POST",
      body: JSON.stringify({ status })
    });
    await loadAdmin();
  } catch (error) {
    setMessage("adminMessage", error.message, true);
  }
}
