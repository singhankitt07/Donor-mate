import 'package:flutter/material.dart';

class AuthController {
  final TextEditingController nameController = TextEditingController();
  final TextEditingController emailController = TextEditingController();
  final TextEditingController phoneController = TextEditingController();
  final TextEditingController bloodGroupController = TextEditingController();
  final TextEditingController passwordController = TextEditingController();

  void loginUser() {
    String phone = phoneController.text;
    String password = passwordController.text;
    
    // Add API call logic here
  }

  void registerUser() {
    String name = nameController.text;
    String email = emailController.text;
    String phone = phoneController.text;
    String bloodGroup = bloodGroupController.text;

    // Add API call logic here
  }
}
