// =====================================================================
//  사이트 설정 — 이 파일만 고치면 이름·색·소개 내용이 바뀝니다.
//  (설치 안내: SETUP.md 3단계·7단계)
// =====================================================================
window.KIT_CONFIG = {
  // ---- Supabase 연결(대시보드 → Project Settings → API Keys / Data API) ----
  SUPABASE_URL: 'https://hzxsffyaiklbogkczwhw.supabase.co',
  SUPABASE_KEY: 'sb_publishable_y9DyvXM3rCBStqByM8XEZg_kXUfEpb-',          // «Publishable key»(또는 옛 «anon public» 키). 비밀 키(secret·service_role)는 절대 넣지 말 것!

  // 학생 아이디를 로그인용 이메일 꼴로 바꿀 때 쓰는 이름. 엣지 함수 kit 의 STUDENT_EMAIL_DOMAIN 과 같아야 한다.
  // 학생이 생긴 뒤에는 바꾸지 말 것(바꾸면 기존 학생이 로그인 못 함).
  STUDENT_EMAIL_DOMAIN: 'students.example.com',

  // ---- 학원 정보 ----
  ACADEMY_NAME: '유주오 수학',                          // 왼쪽 위 이름·브라우저 탭 제목
  TEACHER_NAME: '유주오 선생님',
  SUBJECT: '수학',                                   // 질의응답 안내 문구에 씀(«수학 공부 질문만 받아요»)
  AI_NAME: 'AI 조교',                                // AI 가 단 답변의 이름표
  BRAND_COLOR: '#2F6FED',                            // 대표 색(단추·강조)

  // ---- 소개 페이지(index.html) ----
  INTRO: {
    headline: '개념부터 실전까지,\n끝까지 같이 갑니다.',
    sub: '중·고등 내신과 수능 수학. 소수 정예로 한 명 한 명 챙깁니다.',
    teacher: {
      photo: '',                                     // 예: 'assets/teacher.jpg' (사진 파일을 assets 폴더에 넣고 이름 적기). 비우면 사진 칸 없음
      lines: [],
      message: '모르는 걸 부끄러워하지 않는 교실을 만듭니다. 질문은 언제든 홈페이지 질의응답에 남겨 주세요.',
    },
    classes: [],
    features: [                                      // 특징 3~4개(비우면 그 칸이 안 보임)
      { title: '질문은 언제든', desc: '홈페이지 질의응답에 사진으로 올리면 답이 달립니다.' },
      { title: '빠진 수업은 영상으로', desc: '결석한 수업은 보강 영상으로 볼 수 있습니다.' },
      { title: '소수 정예', desc: '반마다 인원을 적게 두고 개별로 챙깁니다.' },
    ],
    contact: {
      phone: '',
      address: '',
      map_url: '',                                   // 네이버·카카오 지도 주소(선택)
      kakao_url: '',                                 // 카카오톡 오픈채팅·채널 주소(선택)
      hours: '',
    },
  },
};
