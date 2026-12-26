---
name: local-rag-quiz-builder
description: Kiến trúc chuẩn và quy tắc phát triển ứng dụng học tập RAG trắc nghiệm chạy local trên macOS (Apple Silicon) sử dụng Next.js, Gemini API và Pinecone Vector DB. Kích hoạt khi khởi tạo, sửa lỗi hoặc mở rộng tính năng cho app tạo đề trắc nghiệm từ giáo trình PDF/DOCX/PPTX.
---

# Quy chuẩn Kiến trúc & Kỹ thuật: Local AI Quiz App

## 1. Tech Stack & Môi trường (macOS Apple Silicon M4)
- **Framework:** Next.js 15+ (App Router), TypeScript, Tailwind CSS, Lucide React (icons).
- **Local Database (Metadata & Lịch sử):** Sử dụng `better-sqlite3` hoặc lưu file JSON cục bộ trong thư mục `/data` (tự động tạo nếu chưa có, thêm `/data` vào `.gitignore`) để lưu danh sách Khóa học, Tài liệu đã nạp và Lịch sử làm bài. Tránh dùng Prisma/Docker nặng nề vì app chạy local đơn giản.
- **Document Parsing (Node.js runtime):**
  - `.pdf`: Dùng `pdf-parse` (lưu ý import trực tiếp `pdf-parse/lib/pdf-parse.js` hoặc `PDFParse` của `pdf-parse` v2 để tránh lỗi test file mặc định của Next.js).
  - `.docx`: Dùng `mammoth` (`mammoth.extractRawText`).
  - `.pptx`: Dùng `officeparser` (`officeParser.parseOfficeAsync(buffer)`) hoặc giải nén bằng `jszip` đọc từng file `ppt/slides/slide*.xml` và `ppt/notesSlides/notesSlide*.xml` để lấy trọn nội dung từng slide theo đúng thứ tự `[Slide 1] ... [Slide 2] ...`.
- **AI & Vector DB SDK:**
  - **Fast Local Lexical/BM25 + Feature Hashing 768d:** Chạy thuần TypeScript/JavaScript (không dùng Gemini Embedding hay `@huggingface/transformers`).
  - `@google/genai` (SDK chính thức của Google Gemini — chỉ dùng cho sinh câu hỏi trắc nghiệm).
  - `@pinecone-database/pinecone` (Official Pinecone Node SDK).

## 2. Quy chuẩn Quản lý & Lưu trữ API Key (Persistent Local Storage)
- **Lưu trữ vĩnh viễn trên ổ cứng:** Lưu cấu hình (`geminiApiKey`, `geminiModel`, `pineconeApiKey`, `pineconeIndexName`) trực tiếp xuống file cục bộ `/data/config.json` thông qua API route `/api/settings` (GET/POST).
- **Tùy chỉnh Model linh hoạt:** Cho phép người dùng chọn hoặc nhập tên Gemini Model trong modal Cài đặt, giá trị mặc định là **`gemini-3.5-flash-lite`**.

## 3. Luồng Xử lý Indexing & Retrieval Siêu Tốc (Fast Local BM25 + Feature Hashing)
- **Chunking:** Chia nhỏ văn bản trích xuất từ PDF/DOCX/PPTX theo đoạn với `chunkSize = 1500` ký tự, `overlap = 200` ký tự.
- **Loại bỏ hoàn toàn neural embedding nặng:** Không dùng Gemini Embedding (`embedContent`) và không dùng `@huggingface/transformers`. Chuyển sang tạo vector trọng số từ khóa **768 chiều bằng Feature Hashing + TF-IDF / BM25 chuẩn hóa L2** chạy thuần TypeScript/JavaScript (> 5.000 chunks/giây, 0 MB VRAM, 0 API quota), tương thích 100% với Pinecone Index 768 chiều hiện tại.
- **Lưu trữ kép siêu tốc:** Lưu danh sách chunks và chỉ mục cục bộ trực tiếp vào `/data/chunks/<courseId>.json` để truy xuất tức thì (< 5ms), đồng thời upsert lên Pinecone theo lô lớn **200 vectors/lần**.
- **Truy xuất BM25 khi tạo Quiz:** Nếu người dùng để trống "Chủ đề trọng tâm", bốc ngẫu nhiên đều các chunks từ `/data/chunks/<courseId>.json` chia đều cho tất cả các file. Nếu người dùng nhập "Chủ đề trọng tâm", chấm điểm BM25 cục bộ kết hợp query Pinecone bằng vector 768 chiều để lọc đoạn sát từ khóa nhất.
- **Dọn dẹp tiến trình treo khi khởi động:** Khi server khởi động hoặc có lệnh hủy, tự động đánh dấu các job `processing` cũ bị kẹt sang trạng thái `error` để người dùng bấm "Thử lại" ngay lập tức.
- **Namespace Isolation:** Mỗi Khóa học (Course) sử dụng một `namespace` riêng biệt trên Pinecone (`course_<courseId>`).
- **Metadata trên Pinecone:** `{ courseId, fileName, chunkIndex, text }`.

## 4. Quy chuẩn Sinh Câu Hỏi Trắc Nghiệm (Structured Outputs)
- Sử dụng model mặc định là **`gemini-3.5-flash-lite`** (hoặc model người dùng cấu hình trong `/data/config.json`), bọc qua `generateWithRetryAndFallback` (tự động retry 503/429 và fallback sang `gemini-3.5-flash`, `gemini-2.5-flash-lite`).
- **Tối ưu truy xuất khi tạo Quiz:** Nếu người dùng để trống ô "Chủ đề trọng tâm", KHÔNG gọi Gemini Embedding API nữa; thay vào đó query Pinecone bằng một vector ngẫu nhiên chuẩn hóa 768 chiều (random unit vector, L2 = 1) để lấy ngẫu nhiên các chunks từ từng giáo trình, tiết kiệm 100% quota embedding lúc tạo đề. Chỉ gọi Gemini Embedding khi người dùng thực sự nhập từ khóa vào ô "Chủ đề trọng tâm".
- Truy xuất ngữ cảnh từ Pinecone `namespace` của khóa học và dùng **Structured Outputs (`responseSchema` / `responseJsonSchema`)** qua SDK `@google/genai` để trả về JSON câu hỏi trắc nghiệm chuẩn xác.
- **Số lượng câu hỏi mở rộng:** Hỗ trợ `10, 20, 30, 40, 50, 60 câu` (hoặc nhập tùy ý 5–100 câu).
- **Truy xuất phân tầng theo từng file & Pinecone Fallback (Multi-File Quota Allocation):**
  - **Nguồn dữ liệu hợp nhất (Local + Pinecone Fallback):** Duyệt qua toàn bộ các file đã sẵn sàng (`indexed` / `ready`) trong khóa học. Với mỗi file, ưu tiên lấy chunks từ `/data/chunks/<courseId>.json`; nếu file chưa có trong JSON cục bộ, tự động query trực tiếp Pinecone với filter `{ fileName: { $eq: fileName } }` (`topK: 20`) để không bỏ sót bất kỳ giáo trình cũ nào.
  - **Phân bổ chỉ tiêu cứng theo từng file (Hard Per-File Quota):** Chia đều tổng số câu hỏi cho tất cả các file giáo trình (ví dụ 50 câu / 10 file = 5 câu/file). Gom từng nhóm 2–3 file vào một batch nhỏ (~10–15 câu/batch), bọc ngữ cảnh trong thẻ `<document name="...">...</document>` (`[TÀI LIỆU: <fileName>]`) và chỉ định rõ trong prompt số câu bắt buộc cho từng file để Gemini điền đúng `sourceFile`.
  - **Xáo trộn đề thi (Shuffle):** Sau khi hoàn tất các batch, xáo trộn ngẫu nhiên thứ tự câu hỏi để đề thi đan xen kiến thức nhiều chương/file tự nhiên.
- **Truy xuất phân tầng & Sinh cuốn chiếu (Progressive Streaming):**
  - API tạo đề sử dụng `ReadableStream` (định dạng `application/x-ndjson`) để trả kết quả theo từng đợt (batch 12–15 câu, chạy tuần tự kèm delay 500ms) ngay khi hoàn tất, thay vì đợi toàn bộ 50–100 câu mới trả về một lần.
  - Ngay khi batch đầu tiên sinh xong từ Gemini, backend đẩy ngay chunk JSON `{ type: "batch", questions: [...], generatedCount, targetCount }` xuống client.
  - Client nhận được đợt đầu tiên là mở ngay giao diện làm bài trắc nghiệm để người dùng bắt đầu làm luôn, đồng thời âm thầm nối tiếp các câu của đợt sau vào cuối danh sách và hiển thị thanh tiến độ nhỏ gọn ở trên cho tới khi nhận event `{ type: "done" }`.

## 5. Background Processing & Persistent Job State (Chạy ngầm bền vững)
- **Tách biệt tiến trình khỏi kết nối trình duyệt (Fire-and-Forget Worker):** Khi người dùng upload file giáo trình hoặc tạo đề lớn, API route chỉ tiếp nhận dữ liệu, lưu file tạm vào `/data/uploads/` (tự xóa sau khi index xong), tạo ngay bản ghi tác vụ (Job) với trạng thái `processing` vào `/data/jobs.json`, kích hoạt worker chạy ngầm trên Node.js server và trả về `jobId` ngay lập tức (< 200ms). Không giữ kết nối HTTP mở chờ xử lý xong.
- **Tự động phục hồi & Polling trên Frontend:** Lưu trạng thái các file và bộ đề đang xử lý vào database cục bộ (`/data/db.json` & `/data/jobs.json`). Khi mở lại tab trình duyệt hoặc reload trang, frontend tự động gọi `GET /api/jobs` (poll mỗi 2 giây khi còn job `processing`, tự dừng khi tất cả hoàn tất) để hiển thị thanh tiến độ % (ví dụ: *Đang xử lý ngầm (45%) - Đang tạo Vector lô 2/5...*) cho đến khi chuyển sang `completed` hoặc `error` (kèm nút "Thử lại").
- **Tạo đề trắc nghiệm dài chạy ngầm:** Lưu ngay bản ghi đề đang tạo vào lịch sử khóa học từ lúc bắt đầu và cập nhật nối thêm câu hỏi vào `/data/db.json` sau mỗi batch hoàn tất, giúp người dùng có thể đóng tab giữa chừng và mở lại để làm trọn bộ đề trong mục **Lịch sử / Đề gần nhất**.

## 6. Tiêu chuẩn UI/UX & Tương tác
- Giao diện tối giản, tập trung vào việc học (phong cách Notion / Linear), hỗ trợ Dark/Light mode mượt mà.
- Trạng thái Loading rõ ràng: Khi upload file nặng (giáo trình dài), hiển thị tiến trình từng bước: Đang đọc file -> Đang chia nhỏ nội dung -> Đang tạo Vector & lưu Pinecone (kèm trạng thái chờ cooldown nếu gặp 429) -> Hoàn tất.
- Trải nghiệm làm bài: Chọn đáp án có phản hồi trực quan ngay lập tức, hiển thị giải thích kèm tên tài liệu tham chiếu bên dưới mỗi câu hỏi sau khi chọn.
- Mọi button, form, modal đều phải xử lý try/catch và hiển thị thông báo lỗi (Toast) rõ ràng nếu sai API Key hoặc hết quota.
