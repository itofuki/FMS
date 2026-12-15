import { describe, it, expect } from 'vitest';
import { cmidFromUrl, judgeSubmit, parseAttendanceQr, parseOpenSessions, parseRecordedSessions, parseSessionForm } from './attendanceMark';

// 実際の LMS の出欠画面（受け付け中の回があるとき）の形
const VIEW = `<div class="attendance_mobile_view_page">
    <core-course-module-info [module]="module" description="" component="mod_attendance" componentId="104960" [courseId]="courseId">
    </core-course-module-info>
    <ion-item>
        <ion-label>
            <h2>2026/11/25 (水) 12:30PM - 12:50PM</h2>
            <h3></h3>
            <ion-button core-site-plugins-new-content component="mod_attendance" method="mobile_user_form" [args]="{cmid: 104960, courseid: 4135, sessid: 80422, timestamp: 1795577261}" [preSets]="{getFromCache: 0, saveToCache: 0}" refreshOnSuccess="true" samePage="true">
                {{ 'plugin.mod_attendance.submitattendance' | translate }}
            </ion-button>
        </ion-label>
    </ion-item>
    <ion-item><ion-label><ion-grid><ion-row>
      <ion-col size="9">{{ 'plugin.mod_attendance.sessionscompleted' | translate }}</ion-col><ion-col size="2">1</ion-col>
    </ion-row></ion-grid></ion-label></ion-item>
</div>`;

const FORM = `<div class="attendance_mobile_user_form">
    <ion-item>
        <ion-label>{{ 'plugin.mod_attendance.enterpassword' | translate }}:</ion-label>
        <ion-input type="text" name="studentpass" [(ngModel)]="studentpass"></ion-input>
    </ion-item>
    <ion-radio-group [(ngModel)]="status" name="status">
    </ion-radio-group>
    <ion-button class="ion-margin" expand="block" core-site-plugins-new-content component="mod_attendance" method="mobile_view_activity" [args]="{cmid: 104960, courseid: 4135, sessid: 80423, status: status, studentpass: studentpass}">
    </ion-button>
</div>`;

describe('parseOpenSessions（受け付け中の回を探す）', () => {
  it('「出席を送信」ボタンの値と日時を取り出す', () => {
    expect(parseOpenSessions(VIEW)).toEqual([
      { cmid: 104960, courseid: 4135, sessid: 80422, timestamp: 1795577261, label: '2026/11/25 (水) 12:30PM - 12:50PM' },
    ]);
  });
  it('受け付け中の回がなければ空', () => {
    expect(parseOpenSessions(VIEW.replace(/<ion-button[\s\S]*?<\/ion-button>/, ''))).toEqual([]);
  });
});

describe('parseRecordedSessions（もう記録された回）', () => {
  // 状態を自動で付ける回は、出欠の画面を読んだ時点で LMS が記録し、ボタンの代わりに状態の文字を出す
  const recorded = VIEW.replace(/<h3><\/h3>\s*<ion-button[\s\S]*?<\/ion-button>/, '<h3></h3>\n<h3>出席</h3>');
  it('2 つめの <h3>（状態）があれば、日時と状態を取り出す', () => {
    expect(parseRecordedSessions(recorded)).toEqual([{ label: '2026/11/25 (水) 12:30PM - 12:50PM', status: '出席' }]);
    expect(parseOpenSessions(recorded)).toEqual([]);
  });
  it('受け付け中（状態が空）の回は入れない', () => {
    expect(parseRecordedSessions(VIEW)).toEqual([]);
  });
  it('グループ名だけがあり、状態が空なら入れない', () => {
    expect(parseRecordedSessions(VIEW.replace('<h3></h3>', '<h3>A 組</h3>\n<h3></h3>'))).toEqual([]);
  });
});

describe('parseSessionForm（入力画面）', () => {
  it('パスワードの欄があり、選択肢がない', () => {
    expect(parseSessionForm(FORM)).toEqual({ needsPassword: true, statuses: [] });
  });
  it('出欠の状態の選択肢を取り出す', () => {
    const html = FORM.replace('</ion-radio-group>', '<ion-item><ion-label>出席</ion-label><ion-radio value="11"></ion-radio></ion-item><ion-item><ion-label>遅刻</ion-label><ion-radio value="12"></ion-radio></ion-item></ion-radio-group>');
    expect(parseSessionForm(html).statuses).toEqual([{ id: '11', label: '出席' }, { id: '12', label: '遅刻' }]);
  });
});

describe('cmidFromUrl', () => {
  it('出席ページの URL から id を取り出す', () => {
    expect(cmidFromUrl('https://lms-tokyo.iput.ac.jp/mod/attendance/view.php?id=104960')).toBe(104960);
    expect(cmidFromUrl('https://lms-tokyo.iput.ac.jp/course/view.php?id=4135')).toBeNull();
  });
});

describe('judgeSubmit（送ったあと、記録できたか）', () => {
  // 出欠画面: 記録された回の数（completed）と、その回のボタンがあるか（open）
  const view = (completed: number, open: boolean, extra = '') => `<div>${open ? `<ion-item><ion-label><h2>x</h2><ion-button method="mobile_user_form" [args]="{cmid: 1, courseid: 2, sessid: 9, timestamp: 3}"></ion-button></ion-label></ion-item>` : ''}
    <ion-item><ion-label><ion-grid>
      <ion-row><ion-col>{{ 'plugin.mod_attendance.sessionscompleted' | translate }}</ion-col><ion-col>${completed}</ion-col></ion-row>
      <ion-row><ion-col>{{ 'plugin.mod_attendance.sessionstotal' | translate }}</ion-col><ion-col>4</ion-col></ion-row>
    </ion-grid></ion-label></ion-item>${extra}</div>`;

  it('記録したあともボタンが残る LMS でも、記録された回の数が増えれば記録できた', () => {
    expect(judgeSubmit(view(1, true), view(2, true), view(2, true), 9)).toEqual({ ok: true });
  });
  it('返事に「記録しました」の文言があれば記録できた', () => {
    expect(judgeSubmit(view(1, true), view(1, true, "{{ 'plugin.mod_attendance.attendancesuccess' | translate }}"), view(1, true), 9)).toEqual({ ok: true });
  });
  it('その回のボタンが消えれば記録できた', () => {
    expect(judgeSubmit('', view(1, false), view(1, false), 9)).toEqual({ ok: true });
  });
  it('パスワードの誤りは、回の数やボタンより先に決める', () => {
    expect(judgeSubmit(view(1, true), view(1, true, "{{ 'plugin.mod_attendance.incorrectpasswordshort' | translate }}"), view(1, true), 9)).toEqual({ ok: false, reason: 'password' });
  });
  it('どれにも当てはまらなければ、確かめられなかった', () => {
    expect(judgeSubmit(view(1, true), view(1, true), view(1, true), 9)).toEqual({ ok: false, reason: 'unknown' });
  });
});

describe('parseAttendanceQr（出欠の QR コード）', () => {
  const base = 'https://lms-tokyo.iput.ac.jp/mod/attendance/attendance.php';
  it('回の番号とパスワードを取り出す', () => {
    expect(parseAttendanceQr(`${base}?qrpass=aptxi2&sessid=80733`)).toEqual({ sessid: 80733, password: 'aptxi2' });
    expect(parseAttendanceQr(` ${base}?sessid=80733&qrpass=aptxi2 `)).toEqual({ sessid: 80733, password: 'aptxi2' });
  });
  it('出欠の QR でなければ null', () => {
    expect(parseAttendanceQr('https://lms-tokyo.iput.ac.jp/mod/attendance/view.php?id=1')).toBeNull();
    expect(parseAttendanceQr(`https://example.com/mod/attendance/attendance.php?qrpass=a&sessid=1`)).toBeNull();
    expect(parseAttendanceQr(`http://lms-tokyo.iput.ac.jp/mod/attendance/attendance.php?qrpass=a&sessid=1`)).toBeNull();
    expect(parseAttendanceQr(`${base}?sessid=80733`)).toBeNull();
    expect(parseAttendanceQr(`${base}?qrpass=a&sessid=x`)).toBeNull();
    expect(parseAttendanceQr('aptxi2')).toBeNull();
  });
});
