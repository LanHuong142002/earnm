# Dữ liệu offline trên bản web

Bản web của earnm vẫn dùng được khi mất mạng, giống app trên điện thoại. Trang này nói dữ liệu được lưu ở đâu, và vì sao mỗi lúc chỉ một tab chạy earnm.

## Dữ liệu nằm ở đâu

- **Danh sách và thay đổi chưa gửi** (dự án, công việc, ý tưởng, nguyên liệu, sản phẩm, bản nháp, bình luận, ảnh, nhắc nhở, thông báo đã đọc, hồ sơ, giao diện, cùng hàng đợi thay đổi chưa gửi lên server): lưu trong **IndexedDB** của trình duyệt, cơ sở dữ liệu tên `earnm`. IndexedDB chứa được nhiều hơn localStorage (khoảng 5 MB) và không làm trang bị khựng mỗi lần lưu.
- **Phiên đăng nhập, ngôn ngữ, lựa chọn tắt thông báo trên trình duyệt**: vẫn lưu trong localStorage như trước. Thêm một cờ nhỏ `earnm.idb.used` (không chứa dữ liệu cá nhân) đánh dấu trình duyệt này đã dùng IndexedDB.
- **Bản cũ lên bản mới**: dữ liệu bản cũ lưu trong localStorage được chuyển sang IndexedDB ở lần đọc đầu tiên, rồi xóa khỏi localStorage. Người dùng không phải làm gì.
- **Khi trình duyệt không cho dùng IndexedDB** (một số chế độ duyệt riêng tư): earnm dùng localStorage như trước và vẫn chạy bình thường. Nếu IndexedDB đã từng dùng mà lần này không mở được, hoặc bị đầy, earnm không lưu tạm sang chỗ khác (để không đè lên dữ liệu cũ): app chạy bằng dữ liệu từ server và thay đổi làm khi offline sẽ báo là chưa lưu được. Lần sau IndexedDB mở được thì dữ liệu cũ vẫn còn.

Dữ liệu chỉ nằm trên trình duyệt đó. Đăng nhập trên máy hoặc trình duyệt khác thì earnm tải lại từ server.

## Mỗi lúc chỉ một tab

Nếu mở earnm ở hai tab cùng lúc, hai tab có thể ghi đè hàng đợi thay đổi của nhau. Khi đó một thay đổi có thể bị mất hoặc bị gửi hai lần. Vì vậy:

- Tab mở đầu tiên chạy earnm.
- Các tab khác hiện thông báo **"earnm đang mở ở tab khác"** cùng nút **"Dùng ở tab này"**.
- Bấm nút đó thì tab này chạy earnm. Tab kia tải lại và hiện thông báo trên.
- Đóng hoặc tải lại tab đang chạy thì một tab đang chờ tự chạy tiếp, không cần bấm gì.
- Trên máy tính, cửa sổ earnm đã cài như app và các tab của cùng trình duyệt tính chung: mỗi lúc chỉ một nơi chạy. Trên iPhone, earnm mở từ Màn hình chính có dữ liệu riêng, tách khỏi Safari.
- Trình duyệt quá cũ không có Web Locks (Safari dưới 15.4) thì mọi tab đều chạy như trước.

## Khi nào dữ liệu offline có thể mất

- **Xóa dữ liệu trang web** (xóa cookie và dữ liệu trang, hoặc xóa lịch sử kèm dữ liệu trang): các thay đổi làm khi offline mà chưa gửi lên server sẽ mất. Những gì đã gửi thì vẫn còn trên server.
- **Safari (iPhone và Mac)** có thể tự xóa dữ liệu của trang sau khoảng 7 ngày không mở trang đó. Thêm earnm vào Màn hình chính (Chia sẻ → Thêm vào MH chính) rồi mở từ đó thì thường không bị xóa kiểu này.
- **Duyệt riêng tư (ẩn danh)**: dữ liệu mất khi đóng cửa sổ.

Nên mở earnm khi có mạng sau khi làm việc offline, để các thay đổi được gửi lên.
