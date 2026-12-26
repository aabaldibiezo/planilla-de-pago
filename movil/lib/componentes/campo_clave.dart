import 'package:flutter/material.dart';

/// Campo de contraseña con el ojo para ver u ocultar lo escrito.
class CampoClave extends StatefulWidget {
  const CampoClave({
    super.key,
    required this.controller,
    required this.etiqueta,
    this.ayuda,
    this.alEnviar,
  });

  final TextEditingController controller;
  final String etiqueta;
  final String? ayuda;
  final VoidCallback? alEnviar;

  @override
  State<CampoClave> createState() => _CampoClaveState();
}

class _CampoClaveState extends State<CampoClave> {
  bool _oculta = true;

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: widget.controller,
      obscureText: _oculta,
      // Con la clave a la vista, el teclado no debe corregirla ni aprenderla.
      autocorrect: false,
      enableSuggestions: false,
      decoration: InputDecoration(
        labelText: widget.etiqueta,
        helperText: widget.ayuda,
        border: const OutlineInputBorder(),
        suffixIcon: IconButton(
          tooltip: _oculta ? 'Ver contraseña' : 'Ocultar contraseña',
          icon: Icon(_oculta ? Icons.visibility : Icons.visibility_off),
          onPressed: () => setState(() => _oculta = !_oculta),
        ),
      ),
      onSubmitted: (_) => widget.alEnviar?.call(),
    );
  }
}
