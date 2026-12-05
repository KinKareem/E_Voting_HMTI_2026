/* =========================================================
   Forgotpassword.js
   Logic untuk forgot-password.html.
   Tahap 1: minta tautan reset lewat NIM.
   Tahap 2: isi password baru setelah tautan di email diklik.
   ========================================================= */

const forgotForm = document.getElementById("forgot-form");
const forgotSubmit = document.getElementById("forgot-submit");
const forgotStatus = document.getElementById("forgot-status");
const resetForm = document.getElementById("reset-form");
const resetSubmit = document.getElementById("reset-submit");

const urlAwal = new URL(window.URL_AWAL || window.location.href);
const hashAwal = new URLSearchParams(urlAwal.hash.slice(1));

// Hanya terisi kalau template email memakai token_hash (lihat verifyOtp di bawah).
let tokenHash = urlAwal.searchParams.get("token_hash");

function tampilkanStatus(pesan, jenis) {
  forgotStatus.textContent = pesan;
  forgotStatus.className = `status-msg ${jenis}`;
}

function tampilkanFormReset() {
  document.getElementById("page-title").textContent = "Buat Password Baru";
  document.getElementById("page-subtitle").textContent = "Masukkan password baru untuk akun Anda.";
  forgotForm.classList.add("hidden");
  resetForm.classList.remove("hidden");
}

// --- Tentukan tampilan saat halaman dibuka ---
if (hashAwal.get("error")) {
  tampilkanStatus(
    hashAwal.get("error_code") === "otp_expired"
      ? "Tautan reset sudah kedaluwarsa atau sudah pernah dipakai. Silakan minta tautan baru."
      : "Tautan reset tidak dapat digunakan. Silakan minta tautan baru.",
    "error"
  );
  // Bersihkan error dari address bar
  history.replaceState(null, "", window.location.pathname);
} else if (hashAwal.get("type") === "recovery" || tokenHash) {
  tampilkanFormReset();
}

sb.auth.onAuthStateChange((event) => {
  if (event === "PASSWORD_RECOVERY") tampilkanFormReset();
});

// --- Tahap 1: kirim tautan ---
forgotForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  forgotStatus.className = "status-msg hidden";

  const nim = document.getElementById("forgot-nim").value.trim();

  forgotSubmit.disabled = true;
  forgotSubmit.textContent = "Memproses...";

  const result = await Auth.requestPasswordReset(nim);

  forgotSubmit.disabled = false;
  forgotSubmit.textContent = "Kirim Tautan Reset";

  tampilkanStatus(result.message, result.success ? "success" : "error");
});

// --- Tahap 2: simpan password baru ---
resetForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  forgotStatus.className = "status-msg hidden";

  const password = document.getElementById("new-password").value;
  const konfirmasi = document.getElementById("confirm-password").value;

  if (password !== konfirmasi) {
    tampilkanStatus("Konfirmasi password tidak sama.", "error");
    return;
  }

  resetSubmit.disabled = true;
  resetSubmit.textContent = "Menyimpan...";

  let error = null;

  // Token baru ditukar saat tombol ditekan, jadi pemindai email tidak bisa menghanguskannya.
  if (tokenHash) {
    ({ error } = await sb.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" }));
    if (!error) {
      tokenHash = null; // sudah terpakai; percobaan berikutnya memakai sesi yang ada
      history.replaceState(null, "", window.location.pathname);
    }
  }

  if (!error) {
    ({ error } = await sb.auth.updateUser({ password }));
  }

  resetSubmit.disabled = false;
  resetSubmit.textContent = "Simpan Password Baru";

  if (error) {
    const pesan = {
      same_password: "Password baru harus berbeda dari password lama.",
      weak_password: "Password terlalu lemah. Gunakan password yang lebih panjang atau rumit.",
      otp_expired: "Tautan reset sudah kedaluwarsa. Muat ulang halaman, lalu minta tautan baru.",
    }[error.code];
    tampilkanStatus(pesan || "Gagal mengganti password: " + error.message, "error");
    return;
  }

  // Keluar dari sesi pemulihan supaya pengguna login ulang dengan password baru
  await sb.auth.signOut();
  resetForm.classList.add("hidden");
  tampilkanStatus("Password berhasil diganti. Silakan masuk dengan password baru.", "success");
});

// --- Tombol mata: tampilkan / sembunyikan password ---
document.querySelectorAll(".toggle-password").forEach((tombol) => {
  tombol.addEventListener("click", () => {
    const input = document.getElementById(tombol.dataset.target);
    const tampil = input.type === "password";
    input.type = tampil ? "text" : "password";
    tombol.setAttribute("aria-pressed", String(tampil));
    tombol.setAttribute("aria-label", tampil ? "Sembunyikan password" : "Tampilkan password");
  });
});