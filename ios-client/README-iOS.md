# Build file `.ipa` cho iPhone bằng GitHub Actions (macOS miễn phí)

## 1. Đẩy thư mục `d:\omnichat-v4` lên GitHub
Mở terminal tại `d:\omnichat-v4` và chạy:
```bat
git init
git add .
git commit -m "Add OmniChat iOS Capacitor client & GitHub Actions workflow"
git branch -M main
git remote add origin https://github.com/<TEN_TAI_KHOAN>/<TEN_REPO>.git
git push -u origin main
```

## 2. Tải file `OmniChat-iOS.ipa`
1. Vào tab **Actions** trên repo GitHub của bạn.
2. Chọn workflow **Build OmniChat iOS (.ipa)** (tự chạy khi push lên `main`, hoặc bấm **Run workflow**).
3. Chờ máy `macos-latest` build xong, kéo xuống mục **Artifacts** và tải **`OmniChat-iOS-ipa`** (giải nén ra sẽ có file `OmniChat-iOS.ipa`).

## 3. Cài lên iPhone
Vì file `.ipa` build ở chế độ chưa ký (`unsigned`), hãy cài lên iPhone bằng **Sideloadly**, **AltStore**, hoặc **SideStore** trên máy tính (chúng sẽ tự ký bằng Apple ID miễn phí của bạn).

> **Lưu ý khi dùng trên iPhone:** Tại màn hình đăng nhập OmniChat, nhập địa chỉ server đang chạy trên máy Windows của bạn (ví dụ link HTTPS Tailscale Funnel `https://....ts.net` hoặc link LAN `http://192.168.x.x:3000`).
