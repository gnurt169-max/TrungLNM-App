"""
Hệ thống giao diện QSS hiện đại hỗ trợ Dark Mode (mặc định) và Light Mode.
"""

DARK_THEME_QSS = """
QMainWindow, QWidget {
    background-color: #0F172A;
    color: #E2E8F0;
    font-family: "Segoe UI", "SF Pro Text", "Helvetica Neue", Arial, sans-serif;
    font-size: 13px;
}

QFrame#Card {
    background-color: #1E293B;
    border: 1px solid #334155;
    border-radius: 12px;
}

QFrame#DropZone {
    background-color: #162033;
    border: 2px dashed #475569;
    border-radius: 12px;
}

QFrame#DropZone[dragActive="true"] {
    background-color: #1E3A5F;
    border: 2px dashed #38BDF8;
}

QLabel#TitleLabel {
    font-size: 20px;
    font-weight: 700;
    color: #F8FAFC;
    background: transparent;
}

QLabel#SubtitleLabel {
    font-size: 12px;
    color: #94A3B8;
    background: transparent;
}

QLabel#SectionTitle {
    font-size: 13px;
    font-weight: 700;
    color: #F1F5F9;
    background: transparent;
}

QLabel#BadgeLabel {
    background-color: #1E3A5F;
    color: #38BDF8;
    border: 1px solid #0284C7;
    border-radius: 10px;
    padding: 3px 10px;
    font-size: 11px;
    font-weight: 600;
}

QLabel#MutedLabel {
    color: #94A3B8;
    font-size: 12px;
    background: transparent;
}

QLabel#QualityValue {
    color: #38BDF8;
    font-size: 14px;
    font-weight: 700;
    background: transparent;
}

QPushButton {
    background-color: #334155;
    color: #F1F5F9;
    border: 1px solid #475569;
    border-radius: 8px;
    padding: 7px 14px;
    font-weight: 600;
}

QPushButton:hover {
    background-color: #475569;
    border-color: #64748B;
}

QPushButton:pressed {
    background-color: #1E293B;
}

QPushButton:disabled {
    background-color: #1E293B;
    color: #64748B;
    border-color: #334155;
}

QPushButton#PrimaryButton {
    background-color: #2563EB;
    color: #FFFFFF;
    border: none;
    border-radius: 8px;
    padding: 10px 22px;
    font-size: 14px;
    font-weight: 700;
}

QPushButton#PrimaryButton:hover {
    background-color: #3B82F6;
}

QPushButton#PrimaryButton:pressed {
    background-color: #1D4ED8;
}

QPushButton#PrimaryButton:disabled {
    background-color: #1E3A5F;
    color: #64748B;
}

QPushButton#DangerButton {
    background-color: #7F1D1D;
    color: #FECACA;
    border: 1px solid #991B1B;
}

QPushButton#DangerButton:hover {
    background-color: #991B1B;
}

QPushButton#SuccessButton {
    background-color: #059669;
    color: #FFFFFF;
    border: none;
    padding: 9px 16px;
}

QPushButton#SuccessButton:hover {
    background-color: #10B981;
}

QPushButton#RowDeleteButton {
    background-color: transparent;
    color: #94A3B8;
    border: none;
    border-radius: 6px;
    padding: 2px 6px;
    font-weight: 700;
}

QPushButton#RowDeleteButton:hover {
    background-color: #7F1D1D;
    color: #FECACA;
}

QComboBox, QLineEdit {
    background-color: #0F172A;
    color: #F8FAFC;
    border: 1px solid #475569;
    border-radius: 8px;
    padding: 6px 10px;
}

QComboBox:hover, QLineEdit:hover {
    border-color: #38BDF8;
}

QComboBox::drop-down {
    border: none;
    width: 24px;
}

QComboBox QAbstractItemView {
    background-color: #1E293B;
    color: #F8FAFC;
    selection-background-color: #2563EB;
    border: 1px solid #475569;
}

QCheckBox, QRadioButton {
    spacing: 8px;
    color: #E2E8F0;
    background: transparent;
}

QCheckBox:disabled {
    color: #64748B;
}

QSlider::groove:horizontal {
    height: 6px;
    background: #334155;
    border-radius: 3px;
}

QSlider::sub-page:horizontal {
    background: #3B82F6;
    border-radius: 3px;
}

QSlider::handle:horizontal {
    background: #F8FAFC;
    border: 2px solid #3B82F6;
    width: 16px;
    height: 16px;
    margin: -6px 0;
    border-radius: 9px;
}

QSlider::handle:horizontal:disabled {
    background: #475569;
    border-color: #334155;
}

QTableWidget {
    background-color: #0F172A;
    alternate-background-color: #131C31;
    color: #E2E8F0;
    border: 1px solid #334155;
    border-radius: 8px;
    gridline-color: #1E293B;
    selection-background-color: #1E3A5F;
    selection-color: #F8FAFC;
}

QHeaderView::section {
    background-color: #1E293B;
    color: #94A3B8;
    border: none;
    border-bottom: 1px solid #334155;
    padding: 8px 10px;
    font-weight: 700;
    font-size: 12px;
}

QProgressBar {
    background-color: #1E293B;
    border: 1px solid #334155;
    border-radius: 8px;
    text-align: center;
    color: #F8FAFC;
    font-weight: 700;
    height: 22px;
}

QProgressBar::chunk {
    background-color: #2563EB;
    border-radius: 7px;
}

QScrollBar:vertical {
    background: #0F172A;
    width: 10px;
    border-radius: 5px;
}

QScrollBar::handle:vertical {
    background: #334155;
    border-radius: 5px;
    min-height: 24px;
}

QScrollBar::handle:vertical:hover {
    background: #475569;
}

QScrollBar::add-line:vertical, QScrollBar::sub-line:vertical {
    height: 0px;
}
"""

LIGHT_THEME_QSS = """
QMainWindow, QWidget {
    background-color: #F8FAFC;
    color: #0F172A;
    font-family: "Segoe UI", "SF Pro Text", "Helvetica Neue", Arial, sans-serif;
    font-size: 13px;
}

QFrame#Card {
    background-color: #FFFFFF;
    border: 1px solid #E2E8F0;
    border-radius: 12px;
}

QFrame#DropZone {
    background-color: #F1F5F9;
    border: 2px dashed #94A3B8;
    border-radius: 12px;
}

QFrame#DropZone[dragActive="true"] {
    background-color: #DBEAFE;
    border: 2px dashed #2563EB;
}

QLabel#TitleLabel {
    font-size: 20px;
    font-weight: 700;
    color: #0F172A;
    background: transparent;
}

QLabel#SubtitleLabel {
    font-size: 12px;
    color: #64748B;
    background: transparent;
}

QLabel#SectionTitle {
    font-size: 13px;
    font-weight: 700;
    color: #1E293B;
    background: transparent;
}

QLabel#BadgeLabel {
    background-color: #DBEAFE;
    color: #1D4ED8;
    border: 1px solid #93C5FD;
    border-radius: 10px;
    padding: 3px 10px;
    font-size: 11px;
    font-weight: 600;
}

QLabel#MutedLabel {
    color: #64748B;
    font-size: 12px;
    background: transparent;
}

QLabel#QualityValue {
    color: #2563EB;
    font-size: 14px;
    font-weight: 700;
    background: transparent;
}

QPushButton {
    background-color: #FFFFFF;
    color: #1E293B;
    border: 1px solid #CBD5E1;
    border-radius: 8px;
    padding: 7px 14px;
    font-weight: 600;
}

QPushButton:hover {
    background-color: #F1F5F9;
    border-color: #94A3B8;
}

QPushButton:disabled {
    background-color: #F1F5F9;
    color: #94A3B8;
}

QPushButton#PrimaryButton {
    background-color: #2563EB;
    color: #FFFFFF;
    border: none;
    border-radius: 8px;
    padding: 10px 22px;
    font-size: 14px;
    font-weight: 700;
}

QPushButton#PrimaryButton:hover {
    background-color: #1D4ED8;
}

QPushButton#PrimaryButton:disabled {
    background-color: #93C5FD;
    color: #EFF6FF;
}

QPushButton#DangerButton {
    background-color: #FEE2E2;
    color: #B91C1C;
    border: 1px solid #FCA5A5;
}

QPushButton#DangerButton:hover {
    background-color: #FECACA;
}

QPushButton#SuccessButton {
    background-color: #059669;
    color: #FFFFFF;
    border: none;
    padding: 9px 16px;
}

QPushButton#SuccessButton:hover {
    background-color: #047857;
}

QPushButton#RowDeleteButton {
    background-color: transparent;
    color: #64748B;
    border: none;
    border-radius: 6px;
    padding: 2px 6px;
    font-weight: 700;
}

QPushButton#RowDeleteButton:hover {
    background-color: #FEE2E2;
    color: #B91C1C;
}

QComboBox, QLineEdit {
    background-color: #FFFFFF;
    color: #0F172A;
    border: 1px solid #CBD5E1;
    border-radius: 8px;
    padding: 6px 10px;
}

QComboBox:hover, QLineEdit:hover {
    border-color: #2563EB;
}

QCheckBox, QRadioButton {
    spacing: 8px;
    color: #1E293B;
    background: transparent;
}

QSlider::groove:horizontal {
    height: 6px;
    background: #CBD5E1;
    border-radius: 3px;
}

QSlider::sub-page:horizontal {
    background: #2563EB;
    border-radius: 3px;
}

QSlider::handle:horizontal {
    background: #FFFFFF;
    border: 2px solid #2563EB;
    width: 16px;
    height: 16px;
    margin: -6px 0;
    border-radius: 9px;
}

QTableWidget {
    background-color: #FFFFFF;
    alternate-background-color: #F8FAFC;
    color: #0F172A;
    border: 1px solid #E2E8F0;
    border-radius: 8px;
    gridline-color: #F1F5F9;
    selection-background-color: #DBEAFE;
    selection-color: #0F172A;
}

QHeaderView::section {
    background-color: #F1F5F9;
    color: #475569;
    border: none;
    border-bottom: 1px solid #E2E8F0;
    padding: 8px 10px;
    font-weight: 700;
    font-size: 12px;
}

QProgressBar {
    background-color: #E2E8F0;
    border: 1px solid #CBD5E1;
    border-radius: 8px;
    text-align: center;
    color: #0F172A;
    font-weight: 700;
    height: 22px;
}

QProgressBar::chunk {
    background-color: #2563EB;
    border-radius: 7px;
}
"""
