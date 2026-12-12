/* ===== 동기화 설정 (여기 한 곳만 고치면 위젯 4개 전부 적용돼요) =====
   dbUrl   : Firebase Realtime Database 주소
   room    : 데이터를 담는 폴더 이름이에요. Firebase 규칙의 이름(my-widgets)과 같아야 해요.
   encrypt : true면 암호로 잠가서 저장해요 (기본값). 암호는 위젯을 처음 열 때 입력해요. */
window.WIDGET_SYNC = {
  dbUrl: "https://moka-9ab91-default-rtdb.firebaseio.com",
  room: "my-widgets",
  encrypt: true
};
