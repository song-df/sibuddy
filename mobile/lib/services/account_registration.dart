abstract interface class AccountRegistration {
  Future<String> sendSignupCode(String email);
  Future<void> registerAccount(String challenge, String code, String username, String password);
}
