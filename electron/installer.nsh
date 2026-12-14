; NSIS lacks these multi-user strings for Catalan and Galician.
!macroundef addLangs
!macro addLangs
  !ifdef MULTIUSER_INSTALLMODEPAGE
  !define MULTIUSER_TEXT_INSTALLMODE_TITLE "Trieu els usuaris"
  !define MULTIUSER_TEXT_INSTALLMODE_SUBTITLE "Trieu per a quins usuaris voleu configurar Repo Board."
  !define MULTIUSER_INNERTEXT_INSTALLMODE_TOP "Trieu si voleu configurar Repo Board per a vosaltres o per a tots els usuaris. $(^ClickNext)"
  !define MULTIUSER_INNERTEXT_INSTALLMODE_ALLUSERS "Per a tots els usuaris"
  !define MULTIUSER_INNERTEXT_INSTALLMODE_CURRENTUSER "Tan sols per a mi"
  !endif
  !insertmacro MUI_LANGUAGE "Catalan"
  !insertmacro MUI_LANGUAGE "Basque"
  !ifdef MULTIUSER_INSTALLMODEPAGE
  !define MULTIUSER_TEXT_INSTALLMODE_TITLE "Escolla os usuarios"
  !define MULTIUSER_TEXT_INSTALLMODE_SUBTITLE "Escolla para quen quere instalar Repo Board."
  !define MULTIUSER_INNERTEXT_INSTALLMODE_TOP "Escolla se quere instalar Repo Board para vostede ou para todos os usuarios. $(^ClickNext)"
  !define MULTIUSER_INNERTEXT_INSTALLMODE_ALLUSERS "Para todos os usuarios"
  !define MULTIUSER_INNERTEXT_INSTALLMODE_CURRENTUSER "Para min"
  !endif
  !insertmacro MUI_LANGUAGE "Galician"
  !insertmacro MUI_LANGUAGE "SpanishInternational"
  !insertmacro MUI_LANGUAGE "English"
  !insertmacro MUI_LANGUAGE "French"
  !insertmacro MUI_LANGUAGE "Portuguese"
  !insertmacro MUI_LANGUAGE "Italian"
  !insertmacro MUI_LANGUAGE "German"
!macroend

!macro customInstall
  ClearErrors
  FileOpen $0 "$INSTDIR\repo-board-install-language" w
  IfErrors language_write_error
  FileWrite $0 "$LANGUAGE"
  IfErrors language_write_close_error
  FileClose $0
  IfErrors language_write_error
  Goto language_write_done
  language_write_close_error:
    FileClose $0
  language_write_error:
    MessageBox MB_ICONSTOP "Unable to save the selected language."
    Abort
  language_write_done:
!macroend
