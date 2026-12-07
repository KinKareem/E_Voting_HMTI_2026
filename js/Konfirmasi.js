/* =========================================================
   Konfirmasi.js
   Logic untuk admin/konfirmasi.html — menyetujui/menolak
   + search (nama/NIM) dan pagination, keduanya server-side lewat Supabase
   ========================================================= */

function showToast(type, message) {
  let box = document.getElementById("toast-container");
  if (!box) {
    box = document.createElement("div");
    box.id = "toast-container";
    box.className = "toast-container";
    document.body.appendChild(box);
  }

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.setAttribute("role", type === "error" ? "alert" : "status");

  const icon = document.createElement("span");
  icon.className = "toast-icon";
  icon.style.cssText = "width:18px;text-align:center;font-weight:700";
  icon.textContent = type === "success" ? "\u2713" : type === "error" ? "!" : "i";

  const text = document.createElement("p");
  text.className = "toast-message";
  text.textContent = message;

  const close = document.createElement("button");
  close.type = "button";
  close.className = "toast-close";
  close.setAttribute("aria-label", "Tutup notifikasi");
  close.textContent = "\u00d7";

  toast.append(icon, text, close);
  box.appendChild(toast);
  while (box.children.length > 4) box.firstElementChild.remove();


  const dismiss = () => {
    toast.classList.remove("toast-show");
    setTimeout(() => toast.remove(), 450);
  };
  let timer = setTimeout(dismiss, type === "error" ? 6500 : 4000);
  toast.addEventListener("mouseenter", () => clearTimeout(timer));
  toast.addEventListener("mouseleave", () => {
    timer = setTimeout(dismiss, 2500);
  });
  close.addEventListener("click", () => {
    clearTimeout(timer);
    dismiss();
  });

  requestAnimationFrame(() => requestAnimationFrame(() => toast.classList.add("toast-show")));
}

const contentEl = document.getElementById("konfirmasi-content");
const errorEl = document.getElementById("konfirmasi-error");
const paginationEl = document.getElementById("konfirmasi-pagination");
const searchInputEl = document.getElementById("konfirmasi-search");
const pageSizeEl = document.getElementById("konfirmasi-page-size");

let pendingList = [];

// --- state search & pagination ---
let searchTerm = "";
let currentPage = 0; // 0-based
let pageSize = pageSizeEl ? parseInt(pageSizeEl.value, 10) || 10 : 10;
let searchDebounceTimer = null;

// Buang karakter yang bisa mengacaukan sintaks filter PostgREST (, ( ) % _).
// % dan _ sengaja ikut dibuang supaya user tidak bisa menyisipkan wildcard-nya sendiri;
// wildcard untuk pencarian "mengandung teks ini" sudah kita tambahkan sendiri di bawah.
function sanitizeSearchTerm(term) {
  return term.replace(/[,()%_]/g, "").trim();
}

async function loadPending() {
  contentEl.className = "empty-msg";
  contentEl.textContent = "Memuat data...";
  errorEl.className = "status-msg error hidden";

  const from = currentPage * pageSize;
  const to = from + pageSize - 1;

  let query = sb
    .from("tb_pengguna")
    .select("*", { count: "exact" })
    .eq("role", "mahasiswa")
    .eq("status", "pending")
    .not("email", "is", null); // abaikan baris yang belum punya akun (belum mendaftar)

  const term = sanitizeSearchTerm(searchTerm);
  if (term) {
    query = query.or(`nama_lengkap.ilike.%${term}%,nim.ilike.%${term}%`);
  }

  const { data, error, count } = await query
    .order("created_at", { ascending: true })
    .range(from, to);

  if (error) {
    errorEl.textContent = error.message;
    errorEl.className = "status-msg error";
    contentEl.textContent = "";
    paginationEl.innerHTML = "";
    showToast("error", "Data pendaftaran gagal dimuat.");
    return;
  }

  pendingList = data || [];
  const totalCount = count || 0;

  // Kalau halaman saat ini jadi kosong (misal setelah menyetujui/menolak
  // satu-satunya item di halaman terakhir), mundur satu halaman otomatis.
  if (pendingList.length === 0 && currentPage > 0 && totalCount > 0) {
    currentPage -= 1;
    return loadPending();
  }

  renderTable();
  renderPagination(from, totalCount);
}

function renderTable() {
  if (pendingList.length === 0) {
    contentEl.className = "empty-msg";
    contentEl.textContent = searchTerm.trim()
      ? "Tidak ada pendaftaran yang cocok dengan pencarian."
      : "Tidak ada pendaftaran yang menunggu konfirmasi saat ini.";
    return;
  }

  const rows = pendingList
    .map(
      (p) => `
      <tr data-id="${p.id}">
        <td class="strong">${escapeHtml(p.nim)}</td>
        <td>${escapeHtml(p.nama_lengkap)}</td>
        <td class="muted">${escapeHtml(p.email)}</td>
        <td class="muted">${formatDate(p.created_at)}</td>
        <td>
          ${p.ktm_path
          ? `<button class="btn-link" data-ktm="${escapeHtml(p.ktm_path)}">Lihat KTM</button>`
          : `<span class="muted">Belum ada</span>`
        }
        </td>
        <td>
          <div class="action-group">
            <button class="btn-approve" data-action="approved" data-id="${p.id}">Setujui</button>
            <button class="btn-reject" data-action="rejected" data-id="${p.id}" data-nama="${escapeHtml(p.nama_lengkap)} (${escapeHtml(p.nim)})">Tolak</button>
          </div>
        </td>
      </tr>
    `
    )
    .join("");

  contentEl.className = "";
  contentEl.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>NIM</th>
          <th>Nama Lengkap</th>
          <th>Email</th>
          <th>Terdaftar</th>
          <th>KTM</th>
          <th style="text-align:right">Aksi</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;

  document.querySelectorAll("[data-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.action === "rejected") {
        openRejectModal(btn.dataset.id);
        return;
      }
      handleDecision(btn.dataset.id, btn.dataset.action);
    });
  });

  // Bucket "ktm-mahasiswa" privat, jadi link langsung tidak bisa dibuka begitu saja.
  // Perlu signed URL sementara (berlaku 60 detik) yang dibuat saat tombol diklik.
  document.querySelectorAll("[data-ktm]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      const path = btn.dataset.ktm;
      const { data, error } = await sb.storage.from("ktm-mahasiswa").createSignedUrl(path, 60);
      btn.disabled = false;
      if (error || !data) {
        showToast("error", "Gagal membuka file KTM: " + (error ? error.message : "tidak diketahui"));
        return;
      }
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    });
  });
}

function renderPagination(from, totalCount) {
  if (!paginationEl) return;

  if (totalCount === 0) {
    paginationEl.innerHTML = "";
    return;
  }

  const to = Math.min(from + pageSize, totalCount);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  paginationEl.innerHTML = `
    <p class="pagination-info">Menampilkan ${from + 1}&ndash;${to} dari ${totalCount} pendaftaran</p>
    <div class="pagination-controls">
      <button type="button" class="btn-outline" id="konfirmasi-prev" ${currentPage === 0 ? "disabled" : ""}>&larr; Sebelumnya</button>
      <span class="pagination-page">Halaman ${currentPage + 1} dari ${totalPages}</span>
      <button type="button" class="btn-outline" id="konfirmasi-next" ${currentPage >= totalPages - 1 ? "disabled" : ""}>Berikutnya &rarr;</button>
    </div>
  `;

  const prevBtn = document.getElementById("konfirmasi-prev");
  const nextBtn = document.getElementById("konfirmasi-next");
  if (prevBtn) prevBtn.addEventListener("click", () => {
    currentPage -= 1;
    loadPending();
  });
  if (nextBtn) nextBtn.addEventListener("click", () => {
    currentPage += 1;
    loadPending();
  });
}

async function handleDecision(id, decision, emailPayload = null) {
  const target = pendingList.find((p) => p.id === id);
  const buttons = document.querySelectorAll(`[data-id="${id}"]`);
  buttons.forEach((b) => (b.disabled = true));

  // Ditolak: hapus akun + file KTM sepenuhnya (lihat fn_admin_tolak_pendaftaran),
  // bukan cuma ubah status, supaya mahasiswa yang ditolak benar-benar bisa
  // mendaftar ulang dari nol dengan NIM yang sama.
  if (decision === "rejected") {
    // Kirim email DULU sebelum akun dihapus. Kalau email gagal, pendaftaran
    // tidak jadi ditolak, jadi admin bisa mencoba lagi.
    if (emailPayload) {
      const { data: mailRes, error: mailErr } = await sb.functions.invoke("kirim-email-tolak", {
        body: { user_id: id, subject: emailPayload.subject, message: emailPayload.message },
      });
      if (mailErr || (mailRes && mailRes.error)) {
        let detail = (mailRes && mailRes.error) || (mailErr && mailErr.message) || "tidak diketahui";
        if (mailErr && mailErr.context && typeof mailErr.context.json === "function") {
          try { detail = (await mailErr.context.json()).error || detail; } catch (_) { }
        }
        showToast("error", `Email gagal dikirim: ${detail}`);
        buttons.forEach((b) => (b.disabled = false));
        return false;
      }
    }

    const { error } = await sb.rpc("fn_admin_tolak_pendaftaran", { p_user_id: id });

    if (error) {
      showToast("error", `Gagal menolak pendaftaran: ${error.message}`);
      buttons.forEach((b) => (b.disabled = false));
      return false;
    }

    // Akun sudah terhapus. Sekarang hapus file KTM lewat Storage API (Supabase melarang
    // `delete from storage.objects` langsung di SQL, jadi tidak bisa dilakukan di dalam fungsi database).
    // Policy "ktm_mahasiswa: hapus folder sendiri atau admin" mengizinkan admin menghapusnya.
    let ktmGagalDihapus = false;
    if (target && target.ktm_path) {
      const { error: errFile } = await sb.storage.from("ktm-mahasiswa").remove([target.ktm_path]);
      if (errFile) ktmGagalDihapus = true;
    }

    const who = target ? `${target.nama_lengkap} (${target.nim})` : "Mahasiswa";
    if (ktmGagalDihapus) {
      showToast("info", `Pendaftaran ${who} ditolak dan akunnya dihapus, tetapi file KTM gagal dihapus. Hapus manual lewat Supabase Storage.`);
    } else {
      showToast("success", `Pendaftaran ${who} ditolak${emailPayload ? ", email pemberitahuan terkirim," : ""} dan datanya dihapus.`);
    }

    await loadPending();
    return true;
  }

  const { data, error } = await sb
    .from("tb_pengguna")
    .update({ status: decision })
    .eq("id", id)
    .select();

  if (error || !data || data.length === 0) {
    showToast(
      "error",
      error ? `Gagal memperbarui status: ${error.message}` : "Status tidak berubah. Pastikan Anda login sebagai admin."
    );
    buttons.forEach((b) => (b.disabled = false));
    return;
  }

  const who = target ? `${target.nama_lengkap} (${target.nim})` : "Mahasiswa";
  showToast("success", `Pendaftaran ${who} disetujui.`);

  await loadPending();
}

// --- popup tolak pendaftaran + tulis email ---
function openRejectModal(id) {
  const target = pendingList.find((p) => p.id === id);
  if (!target) return;

  const defaultSubject = "Pendaftaran Akun Anda Belum Dapat Disetujui";
  const defaultMessage =
    `Halo ${target.nama_lengkap},\n\n` +
    `Mohon maaf, pendaftaran akun Anda belum dapat kami setujui karena:\n\n` +
    `- [tulis alasan penolakan di sini]\n\n` +
    `Silakan mendaftar ulang dengan data dan foto KTM yang sesuai.\n\n` +
    `Terima kasih.`;

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";
  overlay.innerHTML = `
    <div class="modal modal-wide" role="dialog" aria-modal="true" aria-labelledby="reject-title">
      <h2 class="modal-title" id="reject-title">Tolak Pendaftaran</h2>
      <p class="modal-text">
        <strong>${escapeHtml(target.nama_lengkap)}</strong> (${escapeHtml(target.nim)}).
        Akun, status pendaftaran, dan file KTM akan <strong>dihapus permanen</strong>.
        Mahasiswa ini bisa mendaftar ulang dari awal.
      </p>

      <div class="field">
        <label style="display:flex;gap:8px;align-items:center;cursor:pointer">
          <input type="checkbox" id="reject-send-email" checked style="width:auto" />
          Kirim email pemberitahuan ke mahasiswa
        </label>
      </div>

      <div id="reject-email-fields">
        <div class="field">
          <label>Kepada</label>
          <input type="text" value="${escapeHtml(target.email)}" disabled />
        </div>
        <div class="field">
          <label for="reject-subject">Subjek</label>
          <input type="text" id="reject-subject" maxlength="150" />
        </div>
        <div class="field">
          <label for="reject-message">Pesan <span class="field-hint">(tulis alasan penolakan)</span></label>
          <textarea id="reject-message" rows="9" maxlength="3000"></textarea>
        </div>
      </div>

      <div class="modal-actions">
        <button type="button" class="btn-outline" id="reject-cancel">Batal</button>
        <button type="button" class="btn-primary" id="reject-submit">Tolak &amp; Kirim Email</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const $ = (sel) => overlay.querySelector(sel);
  const sendEl = $("#reject-send-email");
  const fieldsEl = $("#reject-email-fields");
  const subjectEl = $("#reject-subject");
  const messageEl = $("#reject-message");
  const submitEl = $("#reject-submit");
  const cancelEl = $("#reject-cancel");
  subjectEl.value = defaultSubject;
  messageEl.value = defaultMessage;

  let busy = false;
  const close = () => {
    document.removeEventListener("keydown", onKey);
    overlay.remove();
  };
  const onKey = (e) => {
    if (e.key === "Escape" && !busy) close();
  };
  document.addEventListener("keydown", onKey);

  const syncLabel = () => {
    fieldsEl.style.display = sendEl.checked ? "" : "none";
    submitEl.textContent = sendEl.checked ? "Tolak & Kirim Email" : "Tolak Tanpa Email";
  };
  sendEl.addEventListener("change", syncLabel);
  syncLabel();

  cancelEl.addEventListener("click", () => { if (!busy) close(); });
  overlay.addEventListener("mousedown", (e) => { if (e.target === overlay && !busy) close(); });

  submitEl.addEventListener("click", async () => {
    let payload = null;
    if (sendEl.checked) {
      const subject = subjectEl.value.trim();
      const message = messageEl.value.trim();
      if (!subject || !message) {
        showToast("error", "Subjek dan pesan email wajib diisi.");
        return;
      }
      if (message.includes("[tulis alasan")) {
        showToast("error", "Ganti bagian [tulis alasan penolakan di sini] dengan alasan yang sebenarnya.");
        return;
      }
      payload = { subject, message };
    }

    busy = true;
    submitEl.disabled = true;
    cancelEl.disabled = true;
    submitEl.textContent = "Memproses...";

    const ok = await handleDecision(id, "rejected", payload);
    busy = false;
    if (ok) {
      close();
    } else {
      submitEl.disabled = false;
      cancelEl.disabled = false;
      syncLabel();
    }
  });
}

function formatDate(isoString) {
  return new Date(isoString).toLocaleDateString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str ?? "";
  return div.innerHTML;
}

// --- listener search & page size ---
if (searchInputEl) {
  searchInputEl.addEventListener("input", () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      searchTerm = searchInputEl.value;
      currentPage = 0;
      loadPending();
    }, 350); // debounce supaya tidak query tiap ketikan huruf
  });
}

if (pageSizeEl) {
  pageSizeEl.addEventListener("change", () => {
    pageSize = parseInt(pageSizeEl.value, 10) || 10;
    currentPage = 0;
    loadPending();
  });
}

(window.adminReady || Promise.resolve(true)).then((ok) => {
  if (ok) loadPending();
});